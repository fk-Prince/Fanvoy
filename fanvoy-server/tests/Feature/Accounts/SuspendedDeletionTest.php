<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\Cleanup;
use App\Domain\Accounts\EmailCodes;
use App\Domain\Accounts\SuspensionFingerprints;
use App\Models\Admin;
use App\Models\Concert;
use App\Models\ModerationAction;
use App\Models\Report;
use App\Models\User;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\TestCase;

class SuspendedDeletionTest extends TestCase
{
    use WithCodes;

    protected function setUp(): void
    {
        parent::setUp();
        // The cleanup runs here with a later clock, and would delete the photos and videos of the real server.
        Storage::fake('local');
        config(['fanvoy.account_deletion' => true]);
        config(['fanvoy.safety.suspension_key' => str_repeat('k', 32)]);
    }

    private function with(string $token, string $method, string $path, array $body = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token)->json($method, $path, $body);
    }

    private function suspended(array $fields = []): User
    {
        return User::factory()->create(['email' => 'fan@example.com', 'suspended_at' => now()->subDay(), ...$fields]);
    }

    public function test_a_suspended_person_gets_a_token_that_can_only_delete(): void
    {
        $me = $this->suspended();
        $answer = $this->signUp('fan@example.com')->assertStatus(403);
        $token = $answer->json('error.deletionToken');
        $answer->assertExactJson(['error' => ['code' => 'account_suspended', 'deletionToken' => $token]]);

        // Every address of the API that asks for a person, and what a guest may see is seen as a guest.
        $tried = 0;
        foreach (Route::getRoutes() as $route) {
            if (! str_starts_with($route->uri(), 'api/v1') || $route->getName() === 'account.delete' || ! in_array('account', $route->gatherMiddleware(), true)) {
                continue;
            }
            $path = '/'.preg_replace('/\{\w+\??\}/', $me->id, $route->uri());
            $this->assertCode('not_signed_in', $this->with($token, $route->methods()[0], $path));
            $tried++;
        }
        $this->assertGreaterThan(30, $tried);
        $mine = $this->concert(['added_by' => $me->id, 'checked' => false]);
        $this->with($token, 'GET', "/api/v1/concerts/{$mine->id}")->assertOk()->assertJsonPath('addedByMe', null);

        $this->with($token, 'DELETE', '/api/v1/auth/account')->assertNoContent();
        $this->assertDatabaseMissing('users', ['id' => $me->id]);
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertSame(0, Concert::query()->count());
    }

    public function test_the_token_runs_out_and_an_ordinary_one_does_not_delete(): void
    {
        $me = $this->suspended();
        $token = $this->signUp('fan@example.com')->json('error.deletionToken');
        $this->assertCode('account_suspended', $this->api($me, 'DELETE', '/auth/account'));
        $this->travel(16)->minutes();
        $this->assertCode('not_signed_in', $this->with($token, 'DELETE', '/api/v1/auth/account'));
        $this->assertDatabaseHas('users', ['id' => $me->id]);
        // Only the newest one is good.
        $old = $this->signUp('fan@example.com')->json('error.deletionToken');
        $this->signUp('fan@example.com');
        $this->assertCode('not_signed_in', $this->with($old, 'DELETE', '/api/v1/auth/account'));
    }

    public function test_the_token_gives_nothing_more_after_the_suspension_is_lifted(): void
    {
        $me = $this->suspended();
        $token = $this->signUp('fan@example.com')->json('error.deletionToken');
        $me->update(['suspended_at' => null]);
        $this->assertCode('not_signed_in', $this->with($token, 'GET', '/api/v1/profile'));
        $this->with($token, 'DELETE', '/api/v1/auth/account')->assertNoContent();
        $this->assertDatabaseCount('suspension_fingerprints', 0);
    }

    public function test_deleting_does_not_end_the_suspension_and_stores_nothing_readable(): void
    {
        $me = $this->suspended(['google_id' => 'g-123', 'apple_id' => 'a-123']);
        $this->with($this->signUp('fan@example.com')->json('error.deletionToken'), 'DELETE', '/api/v1/auth/account')->assertNoContent();

        $this->assertDatabaseCount('suspension_fingerprints', 3);
        $stored = json_encode(DB::table('suspension_fingerprints')->get());
        foreach (['fan@example', 'g-123', 'a-123', $me->id, $me->display_name, hash('sha256', 'fan@example.com')] as $readable) {
            $this->assertStringNotContainsString($readable, $stored);
        }
        // The same answer, but there is no account left to delete.
        $this->signUp(' FAN@Example.com ')->assertStatus(403)->assertExactJson(['error' => ['code' => 'account_suspended']]);
        $this->assertDatabaseCount('users', 0);
        $this->signUp('other@example.com')->assertOk();
        foreach ([['google' => 'g-123', 'email' => null], ['apple' => 'a-123', 'email' => 'new@example.com'], ['google' => 'new', 'email' => 'fan@example.com']] as $identities) {
            try {
                SuspensionFingerprints::refuse($identities);
                $this->fail('This should be refused.');
            } catch (ServiceError $error) {
                $this->assertSame('account_suspended', $error->errorCode);
            }
        }
        // An id at one provider says nothing about the same text at another.
        SuspensionFingerprints::refuse(['google' => 'a-123', 'email' => 'new@example.com']);
    }

    public function test_someone_who_is_not_suspended_leaves_nothing_and_can_come_back(): void
    {
        $me = User::factory()->create(['email' => 'fan@example.com', 'google_id' => 'g']);
        $this->api($me, 'DELETE', '/auth/account')->assertNoContent();
        $this->assertDatabaseCount('suspension_fingerprints', 0);
        $this->signUp('fan@example.com')->assertOk();
    }

    public function test_without_the_secret_a_suspension_is_never_lost_quietly(): void
    {
        config(['fanvoy.safety.suspension_key' => '']);
        $this->signUp('new@example.com')->assertOk();
        $this->suspended();
        $token = $this->signUp('fan@example.com')->json('error.deletionToken');
        $this->assertCode('unknown', $this->with($token, 'DELETE', '/api/v1/auth/account'));
        $this->assertDatabaseHas('users', ['email' => 'fan@example.com']);

        config(['fanvoy.safety.suspension_key' => str_repeat('k', 32)]);
        $this->with($token, 'DELETE', '/api/v1/auth/account')->assertNoContent();
        config(['fanvoy.safety.suspension_key' => '']);
        $this->assertCode('unknown', $this->signUp('fan@example.com'));
        $this->assertDatabaseMissing('users', ['email' => 'fan@example.com']);
    }

    public function test_a_moderator_can_allow_a_new_account(): void
    {
        $me = $this->suspended(['google_id' => 'g']);
        $admin = Admin::query()->create(['name' => 'Ada', 'email' => 'ada@example.com', 'password' => 'long enough password']);
        ModerationAction::query()->create(['admin_id' => $admin->id, 'action' => 'suspend', 'target_type' => 'user', 'target_id' => $me->id]);
        $this->with($this->signUp('fan@example.com')->json('error.deletionToken'), 'DELETE', '/api/v1/auth/account')->assertNoContent();
        $label = DB::table('suspension_fingerprints')->distinct()->sole('person')->person;
        $this->assertSame($label, ModerationAction::query()->sole()->target_id);
        $path = "/admin/suspended/deleted/{$label}/lift";
        $this->withoutToken()->get($path)->assertRedirect('/admin/sign-in');

        $this->actingAs($admin, 'admin')->get('/admin/suspended')->assertOk()->assertSee($label)->assertSee($path, false)
            ->assertDontSee('fan@example')->assertDontSee($me->display_name)->assertSee('Nobody is suspended');
        $this->get($path)->assertOk()->assertSee($label);
        $this->post($path, ['note' => ''])->assertSessionHasErrors('note');
        $this->assertDatabaseCount('suspension_fingerprints', 2);
        $this->post($path, ['note' => 'Appeal accepted'])->assertRedirect('/admin/suspended')->assertSessionHas('done');
        $this->assertDatabaseCount('suspension_fingerprints', 0);
        $this->assertDatabaseHas('moderation_actions', ['action' => 'lift_deleted', 'target_id' => $label, 'admin_id' => $admin->id, 'note' => 'Appeal accepted']);
        $this->get('/admin/log')->assertOk()->assertSee('Allowed a new account after a suspension');
        $this->post($path, ['note' => 'Again'])->assertSessionHas('problem');
        $this->get($path)->assertNotFound();
        $this->get('/admin/suspended/deleted/x/lift')->assertNotFound();

        $this->signUp('fan@example.com')->assertOk();
    }

    public function test_a_cleanup_that_fails_does_not_keep_words_that_must_go(): void
    {
        [$me, $other] = User::factory()->count(2)->create();
        $this->api($me, 'POST', '/reports', ['targetType' => 'user', 'targetId' => $other->id, 'reason' => 'scam', 'details' => 'my words'])->assertNoContent();
        $this->api($me, 'DELETE', '/auth/account')->assertNoContent();
        DB::table('email_codes')->insert(['challenge_hash' => 'x', 'email_hash' => EmailCodes::addressHash('x@example.com'), 'code_hash' => 'x', 'expires_at' => Iso::instant(now()), 'created_at' => Iso::instant(now())]);
        $this->travelTo(now()->addDays(61)->startOfHour());
        $broken = true;
        $this->app->bind(Cleanup::class, function () use (&$broken): Cleanup {
            return $broken ? throw new RuntimeException('broken') : $this->app->build(Cleanup::class);
        });

        $this->artisan('schedule:run');
        $this->assertSame('', Report::query()->sole()->details);
        $this->assertDatabaseCount('email_codes', 1);

        $broken = false;
        $this->travel(1)->hours();
        $this->artisan('schedule:run')->assertSuccessful();
        $this->assertDatabaseCount('email_codes', 0);
    }
}
