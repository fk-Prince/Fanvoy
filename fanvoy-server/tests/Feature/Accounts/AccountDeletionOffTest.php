<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\Cleanup;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** The owner's choice: people cannot delete their own account. DeleteAccountTest and others test it switched on. */
class AccountDeletionOffTest extends TestCase
{
    use WithCodes;

    private const array UNDERAGE = ['reason' => 'underage'];

    protected function setUp(): void
    {
        parent::setUp();
        config(['fanvoy.account_deletion' => false]);
    }

    private function deleteWith(string $token, array $body = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token)->deleteJson('/api/v1/auth/account', $body);
    }

    public function test_it_is_off_unless_the_server_says_otherwise(): void
    {
        $fresh = function (?string $value): bool {
            $before = $_ENV['ACCOUNT_DELETION'] ?? null;
            $server = $_SERVER['ACCOUNT_DELETION'] ?? null;
            unset($_ENV['ACCOUNT_DELETION'], $_SERVER['ACCOUNT_DELETION']);
            if ($value !== null) {
                $_ENV['ACCOUNT_DELETION'] = $_SERVER['ACCOUNT_DELETION'] = $value;
            }
            try {
                return (require config_path('fanvoy.php'))['account_deletion'];
            } finally {
                unset($_ENV['ACCOUNT_DELETION'], $_SERVER['ACCOUNT_DELETION']);
                $before === null || $_ENV['ACCOUNT_DELETION'] = $before;
                $server === null || $_SERVER['ACCOUNT_DELETION'] = $server;
            }
        };
        $this->assertFalse($fresh('false'));
        $this->assertFalse($fresh(''));
        $this->assertTrue($fresh('true'));
    }

    public function test_nobody_can_delete_their_own_account(): void
    {
        $me = User::factory()->create();
        $unfinished = User::factory()->withoutProfile()->create();
        foreach ([$me, $unfinished] as $person) {
            $this->assertCode('method_unavailable', $this->api($person, 'DELETE', '/auth/account')->assertStatus(409));
            $this->assertCode('method_unavailable', $this->api($person, 'DELETE', '/auth/account', ['reason' => null]));
        }
        foreach (['bored', 'UNDERAGE', 18, true, ['underage']] as $reason) {
            $this->assertCode('invalid', $this->api($me, 'DELETE', '/auth/account', ['reason' => $reason])->assertStatus(422));
        }
        // Only the body counts.
        $this->assertCode('method_unavailable', $this->api($me, 'DELETE', '/auth/account?reason=underage'));
        $this->assertCode('not_signed_in', $this->api(null, 'DELETE', '/auth/account', self::UNDERAGE));
        $this->assertDatabaseCount('users', 2);
        $this->api($me, 'GET', '/profile')->assertOk()->assertJsonPath('id', $me->id);
    }

    public function test_someone_under_18_is_removed_at_once(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('photos/mine.jpg', 'x');
        [$me, $friend] = User::factory()->count(2)->create();
        $me->update(['photo_path' => 'photos/mine.jpg']);
        $group = $this->group($this->concert(), $me, [$friend]);
        $token = $me->createToken('phone')->plainTextToken;

        $this->deleteWith($token, self::UNDERAGE)->assertNoContent();

        $this->assertSame([$friend->id], User::query()->pluck('id')->all());
        $this->assertSame($friend->id, $group->refresh()->organizer_id);
        $this->assertDatabaseCount('personal_access_tokens', 0);
        Storage::disk('local')->assertMissing('photos/mine.jpg');
        $this->assertCode('not_signed_in', $this->deleteWith($token, self::UNDERAGE));

        // Also before the profile is finished.
        $this->api(User::factory()->withoutProfile()->create(), 'DELETE', '/auth/account', self::UNDERAGE)->assertNoContent();
        $this->assertDatabaseCount('users', 1);
    }

    /** @return array<string, mixed> */
    private function adultProfile(): array
    {
        return ['displayName' => 'Fan', 'birthDate' => '1990-01-01', 'homeCity' => 'Lisbon', 'homeCountry' => 'PT', 'languages' => ['en'], 'bio' => '',
            'style' => null, 'favoriteArtistIds' => [], 'gender' => null];
    }

    public function test_after_that_another_birth_date_does_not_help_for_a_day(): void
    {
        foreach ([false, true] as $isOn) {
            config(['fanvoy.account_deletion' => $isOn]);
            $email = $isOn ? 'on@example.com' : 'off@example.com';
            $this->api(User::factory()->create(['email' => $email]), 'DELETE', '/auth/account', self::UNDERAGE)->assertNoContent();
            $until = now()->addHours(24);

            $this->signUp($email)->assertOk()->assertJsonPath('session.hasProfile', false);
            $new = User::query()->where('email', $email)->sole();
            $this->assertCode('underage', $this->api($new, 'PUT', '/profile', $this->adultProfile()));
            $this->travelTo($until->copy()->subMinute());
            $this->assertCode('underage', $this->api($new, 'PUT', '/profile', $this->adultProfile()));
            $this->travelTo($until->copy()->addMinute());
            $this->api($new, 'PUT', '/profile', $this->adultProfile())->assertOk();
        }
        // Any other deletion starts no wait.
        $this->api(User::factory()->create(['email' => 'adult@example.com']), 'DELETE', '/auth/account')->assertNoContent();
        $this->signUp('adult@example.com')->assertOk();
        $this->api(User::query()->where('email', 'adult@example.com')->sole(), 'PUT', '/profile', $this->adultProfile())->assertOk();
    }

    public function test_a_wait_that_is_running_stays_as_it_is(): void
    {
        foreach (['short@example.com' => 5, 'long@example.com' => 40] as $email => $hours) {
            $until = now()->addHours($hours)->startOfSecond();
            $me = User::factory()->withoutProfile()->create(['email' => $email]);
            $me->forceFill(['profile_refused_until' => $until])->save();
            $this->api($me, 'DELETE', '/auth/account', self::UNDERAGE)->assertNoContent();
            $this->signUp($email)->assertOk();
            $this->assertTrue($until->equalTo(User::query()->where('email', $email)->sole()->profile_refused_until));
        }
    }

    public function test_the_wait_never_stops_the_removal(): void
    {
        // Nothing a new account could be recognized by.
        $this->api(User::factory()->create(['email' => null]), 'DELETE', '/auth/account', self::UNDERAGE)->assertNoContent();
        $this->assertDatabaseCount('kept_limits', 0);

        Log::spy();
        foreach (['', 'too short'] as $key) {
            config(['fanvoy.safety.suspension_key' => $key]);
            $this->api(User::factory()->create(['email' => 'fan@example.com']), 'DELETE', '/auth/account', self::UNDERAGE)->assertNoContent();
        }
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('kept_limits', 0);
        Log::shouldHaveReceived('error')->twice()->withArgs(fn (string $said): bool => str_contains($said, 'SUSPENSION_KEY') && ! str_contains($said, 'fan@'));

        // What the secret protects still does: a block is not lost, so this person cannot be removed without it.
        $blocked = User::factory()->create();
        $this->block(User::factory()->create(), $blocked);
        $this->assertCode('unknown', $this->api($blocked, 'DELETE', '/auth/account', self::UNDERAGE));
        $this->assertDatabaseHas('users', ['id' => $blocked->id]);
    }

    public function test_a_suspended_person_gets_no_token_and_cannot_escape(): void
    {
        $me = User::factory()->create(['email' => 'fan@example.com', 'suspended_at' => now()]);
        $old = $me->createToken('phone')->plainTextToken;

        $this->assertCode('account_suspended', $this->signUp('fan@example.com')->assertStatus(403));
        // The old ones are signed out as before, and nothing takes their place.
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertCode('not_signed_in', $this->deleteWith($old, self::UNDERAGE));

        foreach ([[], self::UNDERAGE, ['reason' => 'other']] as $body) {
            $this->assertCode('account_suspended', $this->api($me, 'DELETE', '/auth/account', $body)->assertStatus(403));
        }
        $this->assertDatabaseHas('users', ['id' => $me->id]);
    }

    public function test_a_token_from_before_no_longer_deletes(): void
    {
        config(['fanvoy.account_deletion' => true]);
        $me = User::factory()->create(['email' => 'fan@example.com', 'suspended_at' => now()]);
        $token = $this->signUp('fan@example.com')->json('error.deletionToken');
        $this->assertIsString($token);

        config(['fanvoy.account_deletion' => false]);
        foreach ([[], self::UNDERAGE] as $body) {
            $this->assertCode('not_signed_in', $this->deleteWith($token, $body));
        }
        // Not after the suspension is lifted either.
        $me->update(['suspended_at' => null]);
        $this->assertCode('not_signed_in', $this->deleteWith($token, self::UNDERAGE));
        $this->assertDatabaseHas('users', ['id' => $me->id]);

        // Within its 15 minutes it is the setting alone that stops it.
        config(['fanvoy.account_deletion' => true]);
        $this->deleteWith($token)->assertNoContent();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_accounts_that_were_never_finished_still_go(): void
    {
        Storage::fake('local');
        $finished = User::factory()->create();
        $unfinished = User::factory()->withoutProfile()->create();
        DB::table('users')->update(['created_at' => now()->subDays(31)]);

        $this->app->make(Cleanup::class)->run();

        $this->assertSame([$finished->id], User::query()->pluck('id')->all());
        $this->assertDatabaseMissing('users', ['id' => $unfinished->id]);
    }
}
