<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\AccountDeletion;
use App\Domain\Accounts\Cleanup;
use App\Domain\Accounts\Identity\CheckResult;
use App\Domain\Accounts\Identity\IdentityProvider;
use App\Domain\Accounts\Identity\StartedCheck;
use App\Models\IdentityCheck;
use App\Models\User;
use App\Support\Iso;
use App\Support\Limits;
use App\Support\ServiceError;
use Illuminate\Cache\RateLimiter;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class IdentityTest extends TestCase
{
    private function useFake(): void
    {
        config(['fanvoy.identity.provider' => 'fake']);
        $this->app->bind('identity.fake', fn () => new class implements IdentityProvider
        {
            public function start(User $user): StartedCheck
            {
                $reference = 'check-'.(IdentityCheck::query()->count() + 1);

                return new StartedCheck($reference, "https://checks.example/{$reference}");
            }

            public function readWebhook(Request $request): CheckResult
            {
                if (! hash_equals(hash_hmac('sha256', $request->getContent(), 'secret'), (string) $request->header('X-Signature'))) {
                    throw new ServiceError('not_allowed');
                }

                return new CheckResult($request->json('reference'), $request->json('status'));
            }
        });
    }

    private function call_(string $reference, string $status, ?string $signature = null): TestResponse
    {
        $body = json_encode(['reference' => $reference, 'status' => $status]);

        return $this->withoutToken()->postJson('/api/v1/identity/webhook', json_decode($body, true), ['X-Signature' => $signature ?? hash_hmac('sha256', $body, 'secret')]);
    }

    public function test_without_a_provider_nothing_works(): void
    {
        $me = User::factory()->create();
        foreach ([null, '', 'unknown'] as $name) {
            config(['fanvoy.identity.provider' => $name]);
            $this->assertCode('method_unavailable', $this->api($me, 'POST', '/profile/verification')->assertStatus(409));
            $this->assertCode('method_unavailable', $this->call_('x', 'passed'));
        }
        $this->assertSame('none', $me->refresh()->verification);
    }

    public function test_only_a_passed_and_signed_check_verifies_and_only_that_person(): void
    {
        $this->useFake();
        [$me, $other] = User::factory()->count(2)->create();
        $this->assertCode('profile_required', $this->api(User::factory()->withoutProfile()->create(), 'POST', '/profile/verification'));
        $this->api($me, 'POST', '/profile/verification')->assertExactJson(['url' => 'https://checks.example/check-1']);
        $this->api($other, 'POST', '/profile/verification')->assertOk();

        $this->assertCode('not_allowed', $this->call_('check-1', 'passed', 'forged')->assertStatus(403));
        $this->call_('check-1', 'pending')->assertNoContent();
        $this->call_('unknown', 'passed')->assertNoContent();
        $this->call_('check-2', 'failed')->assertNoContent();
        // A decision is final.
        $this->call_('check-2', 'passed')->assertNoContent();
        $this->assertSame(['none', 'none'], [$me->refresh()->verification, $other->refresh()->verification]);

        $this->call_('check-1', 'passed')->assertNoContent();
        $this->assertSame(['provider', 'none'], [$me->refresh()->verification, $other->refresh()->verification]);
        $this->assertCode('not_allowed', $this->api($me, 'POST', '/profile/verification'));
        // The same call sent again after the birth date changed.
        $me->update(['verification' => 'none']);
        $this->call_('check-1', 'passed')->assertNoContent();
        $this->assertSame('none', $me->refresh()->verification);
    }

    public function test_a_check_counts_only_for_the_birth_date_it_began_with(): void
    {
        $this->useFake();
        $fake = $this->app->make('identity.fake');
        // The date changes while the provider is being asked.
        $this->app->bind('identity.fake', fn () => new class($fake) implements IdentityProvider
        {
            public function __construct(private readonly IdentityProvider $real) {}

            public function start(User $user): StartedCheck
            {
                DB::table('users')->where('id', $user->id)->update(['birth_date' => '1960-01-01']);

                return $this->real->start($user);
            }

            public function readWebhook(Request $request): CheckResult
            {
                return $this->real->readWebhook($request);
            }
        });
        $me = User::factory()->create();
        $this->assertCode('not_allowed', $this->api($me, 'POST', '/profile/verification'));
        $this->call_('check-1', 'passed')->assertNoContent();
        $this->assertSame('none', $me->refresh()->verification);

        // And between the start and the answer.
        $this->useFake();
        $this->api($me, 'POST', '/profile/verification')->assertOk();
        $this->assertSame('1960-01-01', IdentityCheck::query()->sole()->birth_date->format('Y-m-d'));
        DB::table('users')->where('id', $me->id)->update(['birth_date' => '1961-01-01']);
        $this->call_('check-1', 'passed')->assertNoContent();
        $this->assertSame('none', $me->refresh()->verification);
        $check = IdentityCheck::query()->sole();
        $this->assertSame(['cancelled', null], [$check->status, $check->birth_date]);
    }

    public function test_accounts_that_were_never_finished_go_after_30_days(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('photos/x.jpg', 'x');
        $unfinished = User::factory()->withoutProfile();
        $old = ['created_at' => now()->subDays(31)];
        $gone = $unfinished->create([...$old, 'photo_path' => 'photos/x.jpg']);
        $gone->createToken('t')->accessToken->forceFill($old)->save();
        $kept = [
            $unfinished->create(['created_at' => now()->subDays(29)]),
            $unfinished->create([...$old, 'suspended_at' => now()]),
            User::factory()->create($old),
            $back = $unfinished->create($old),
        ];
        $back->createToken('signed in again yesterday')->accessToken->forceFill(['created_at' => now()->subDay()])->save();
        app(Cleanup::class)->run();
        $this->assertEqualsCanonicalizing(array_map(fn (User $u): string => $u->id, $kept), User::query()->pluck('id')->all());
        Storage::disk('local')->assertMissing('photos/x.jpg');
    }

    public function test_the_cache_keeps_nothing_that_ran_out_and_nothing_of_a_deleted_person(): void
    {
        config(['cache.default' => 'database', 'mail.default' => 'array']);
        $this->app->forgetInstance(RateLimiter::class);
        \Illuminate\Support\Facades\RateLimiter::clearResolvedInstances();
        Limits::register();
        $me = User::factory()->create(['email' => 'fan+x@example.com']);
        $before = DB::table('cache')->count();
        $challenge = $this->api(null, 'POST', '/auth/email-code', ['email' => 'fan+x@example.com'])->assertOk()->json('challenge');
        $this->api(null, 'POST', '/auth/sign-up', ['email' => 'fan+x@example.com', 'password' => 'violet kettle 42', 'challenge' => $challenge, 'code' => '000000']);
        $this->assertCode('credentials_wrong', $this->api(null, 'POST', '/auth/sign-in', ['method' => 'password', 'email' => 'fan+x@example.com', 'password' => 'violet kettle 42']));
        $this->api($me, 'PUT', '/settings');
        $codes = fn () => DB::table('cache')->where(fn ($q) => $q->where('key', 'like', '%code-%')->orWhere('key', 'like', '%password-%'))
            ->whereNot(fn ($q) => $q->where('key', 'like', '%code-server%')->orWhere('key', 'like', '%-block%')->orWhere('key', 'like', '%-network%'))->count();
        $mine = fn () => DB::table('cache')->where('key', 'like', '%'.md5("writesw:{$me->id}").'%')->count();
        $this->assertGreaterThanOrEqual(12, $codes());
        $this->assertGreaterThan(0, $mine());
        // No address is readable in the keys, also not as a plain hash.
        $keys = DB::table('cache')->pluck('key')->join(' ');
        foreach (['127.0.0.1', md5('sign-ins:127.0.0.1'), md5('api127.0.0.1'), 'fan'.'@example'] as $readable) {
            $this->assertStringNotContainsString($readable, $keys);
        }

        $this->app->make(AccountDeletion::class)->delete($me->id);
        $this->assertSame([0, 0], [$codes(), $mine()]);

        Cache::put('stays', 1, now()->addDays(3));
        Cache::lock('stays', 3 * 86_400)->get();
        Cache::lock('goes', 60)->get();
        $this->assertGreaterThan($before, DB::table('cache')->count());
        $this->travel(2)->days();
        $this->app->build(Cleanup::class)->run();
        $this->assertSame([1, 1], [DB::table('cache')->count(), DB::table('cache_locks')->count()]);
        $this->assertSame(1, Cache::get('stays'));
    }

    public function test_cleanup_removes_only_what_is_old(): void
    {
        Storage::fake('local');
        $me = User::factory()->create(['photo_path' => 'photos/used.jpg']);
        foreach (['old' => now()->subMinute(), 'live' => now()->addMinute()] as $name => $expires) {
            DB::table('email_codes')->insert(['challenge_hash' => $name, 'email_hash' => $name, 'code_hash' => 'x', 'expires_at' => Iso::instant($expires), 'created_at' => Iso::instant(now())]);
            $me->createToken($name, ['*'], $expires);
        }
        $me->createToken('endless');
        foreach (['used', 'left-behind', 'just-uploaded'] as $name) {
            Storage::disk('local')->put("photos/{$name}.jpg", 'x');
            $name === 'just-uploaded' || touch(Storage::disk('local')->path("photos/{$name}.jpg"), time() - 2 * 86400);
        }
        app(Cleanup::class)->run();
        $this->assertSame(['live'], DB::table('email_codes')->pluck('email_hash')->all());
        $this->assertEqualsCanonicalizing(['live', 'endless'], $me->tokens()->pluck('name')->all());
        $this->assertEqualsCanonicalizing(['photos/used.jpg', 'photos/just-uploaded.jpg'], Storage::disk('local')->allFiles());
    }
}
