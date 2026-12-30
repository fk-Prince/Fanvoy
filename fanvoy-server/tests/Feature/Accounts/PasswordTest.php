<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\Accounts;
use App\Domain\Accounts\EmailCodes;
use App\Domain\Accounts\NewSignInMail;
use App\Domain\Accounts\PasswordChangedMail;
use App\Domain\Accounts\Passwords;
use App\Events\Changed;
use App\Models\PushToken;
use App\Models\User;
use App\Support\ServiceError;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\TestCase;

class PasswordTest extends TestCase
{
    use WithCodes;

    private const string OTHER = 'quiet lantern 77';

    private function fan(array $fields = []): User
    {
        return User::factory()->create(['email' => 'fan@example.com', 'password' => Passwords::hash(self::PASSWORD), ...$fields]);
    }

    private function onNetwork(string $ip): static
    {
        return $this->withServerVariables(['REMOTE_ADDR' => $ip]);
    }

    /** With a token that is really in use, unlike `api`, which makes a new one each time. */
    private function change(string $token, array $body): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token)->putJson('/api/v1/auth/password', $body);
    }

    private function pushToken(User $user, string $name): string
    {
        return PushToken::query()->create(['user_id' => $user->id, 'token' => "ExponentPushToken[{$name}]", 'platform' => 'ios'])->token;
    }

    public function test_sign_up_then_sign_in_with_the_password(): void
    {
        $id = $this->signUp(' New.Fan@Example.com ')->assertOk()->json('session.userId');
        $user = User::query()->sole();
        $this->assertSame([$id, 'new.fan@example.com'], [$user->id, $user->email]);
        $this->assertTrue(Hash::check(self::PASSWORD, $user->password));
        $this->assertArrayNotHasKey('password', $user->toArray());
        Mail::assertNotSent(PasswordChangedMail::class);
        Mail::assertNotSent(NewSignInMail::class);

        $answer = $this->signInWith('NEW.fan@example.com ', self::PASSWORD)->assertOk();
        $answer->assertExactJson(['token' => $answer->json('token'), 'session' => ['userId' => $id, 'method' => 'password', 'hasProfile' => false]]);
        Mail::assertSent(NewSignInMail::class, 1);
        $this->app['auth']->forgetGuards();
        $this->withToken($answer->json('token'))->getJson('/api/v1/auth/session')
            ->assertExactJson(['userId' => $id, 'method' => 'password', 'hasProfile' => false, 'hasPassword' => true]);
    }

    public function test_sign_up_for_an_account_that_has_a_password_changes_nothing(): void
    {
        $before = $this->fan()->password;
        $this->assertCode('account_exists', $this->signUp('fan@example.com', self::OTHER)->assertStatus(409));
        // Without the code nobody learns it.
        $this->assertCode('code_expired', $this->api(null, 'POST', '/auth/sign-up', ['email' => 'fan@example.com', 'password' => self::OTHER, 'challenge' => str_repeat('0', 64), 'code' => '123456']));
        $this->assertSame($before, User::query()->sole()->password);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_an_account_without_a_password_gets_one_by_signing_up(): void
    {
        $user = $this->fan(['password' => null, 'google_id' => 'g-1']);
        $this->assertCode('credentials_wrong', $this->signInWith('fan@example.com', self::PASSWORD)->assertStatus(422));
        $this->signUp('fan@example.com')->assertOk()->assertJsonPath('session.userId', $user->id)->assertJsonPath('session.hasProfile', true);
        Mail::assertSent(PasswordChangedMail::class, fn (PasswordChangedMail $m): bool => $m->hasTo('fan@example.com'));
        $this->signInWith('fan@example.com', self::PASSWORD)->assertOk();
        $this->assertSame('g-1', $user->refresh()->google_id);
    }

    public function test_nobody_learns_who_has_an_account_from_the_answer_or_from_the_work(): void
    {
        $this->fan();
        $this->fan(['email' => 'google@example.com', 'password' => null]);
        $this->fan(['email' => 'suspended@example.com', 'suspended_at' => now()]);
        $work = 0;
        Hash::shouldReceive('make')->andReturnUsing(function () use (&$work): string {
            $work++;

            return 'x';
        });
        Hash::shouldReceive('check')->andReturnUsing(function () use (&$work): bool {
            $work++;

            return false;
        });
        foreach (['fan@example.com', 'google@example.com', 'suspended@example.com', 'nobody@example.com'] as $i => $email) {
            foreach (['wrong password', str_repeat('x', 73), "null\0byte", ' '] as $j => $password) {
                $work = 0;
                $this->onNetwork("10.1.{$i}.{$j}");
                $this->assertCode('credentials_wrong', $this->signInWith($email, $password)->assertStatus(422));
                $this->assertSame(1, $work, "{$email} {$j}");
            }
            // The limits are the same for all of them, and come before the work.
            $this->onNetwork("10.2.{$i}.1");
            $said = [];
            for ($try = 0; $try < 7; $try++) {
                $said[] = $this->signInWith($email, 'wrong password')->json('error.code');
            }
            $this->assertSame([...array_fill(0, 5, 'credentials_wrong'), 'too_many_attempts', 'too_many_attempts'], $said);
            $this->assertSame(6, $work);
        }
    }

    public function test_only_the_whole_password_exactly_as_typed_is_right(): void
    {
        $long = ' '.str_repeat('é', 35).' ';
        $this->assertSame(72, strlen($long));
        $this->signUp('fan@example.com', $long)->assertOk();
        $this->onNetwork('10.1.0.1')->signInWith('fan@example.com', $long)->assertOk();
        // Bcrypt itself would take all but the second one.
        foreach ([trim($long), "{$long}x", "{$long}\0", mb_strtoupper($long)] as $i => $wrong) {
            $this->assertCode('credentials_wrong', $this->onNetwork("10.1.1.{$i}")->signInWith('fan@example.com', $wrong));
        }
        $token = $this->signInWith('fan@example.com', $long)->json('token');
        $this->change($token, ['currentPassword' => trim($long), 'newPassword' => '  two spaces  '])->assertStatus(422);
        $this->change($token, ['currentPassword' => $long, 'newPassword' => '  two spaces  '])->assertNoContent();
        $this->assertCode('credentials_wrong', $this->signInWith('fan@example.com', 'two spaces'));
        $this->signInWith('fan@example.com', '  two spaces  ')->assertOk();
    }

    public function test_weak_passwords_are_refused_everywhere_and_do_not_use_up_the_code(): void
    {
        $proof = $this->emailed('someone.long@example.com');
        $weak = ['', '7 bytes', str_repeat('x', 73), str_repeat('é', 37), "with a \0 byte", 'password1', 'PassWord1', 'QWERTYUIOP', '1234567890', 'iloveyou', 'Someone.Long@example.com', 'SOMEONE.LONG'];
        $me = $this->fan(['email' => 'someone.long@example.com', 'password' => null]);
        foreach ($weak as $password) {
            $code = $password === '' ? 'invalid' : 'password_weak';
            foreach (['/auth/sign-up', '/auth/password/reset'] as $path) {
                $body = ['email' => 'someone.long@example.com', 'password' => $password, ...$proof];
                $this->onNetwork('10.1.0.'.random_int(1, 250))->assertCode($code, $this->api(null, 'POST', $path, $body)->assertStatus(422));
            }
            $this->assertCode($code, $this->api($me, 'PUT', '/auth/password', ['newPassword' => $password]));
        }
        $this->assertNull($me->refresh()->password);
        // Eight bytes are enough, whatever they are.
        $this->api(null, 'POST', '/auth/sign-up', ['email' => 'someone.long@example.com', 'password' => 'ñandú 7', ...$proof])->assertStatus(200);
    }

    public function test_the_list_of_common_passwords_is_in_order(): void
    {
        $lines = file(resource_path('common-passwords.txt'), FILE_IGNORE_NEW_LINES);
        $this->assertGreaterThan(3000, count($lines));
        foreach ($lines as $line) {
            // Anything else in it would never match.
            $this->assertTrue(mb_strtolower($line) === $line && strlen($line) >= 8 && strlen($line) <= 72, $line);
        }
    }

    public function test_a_stranger_does_not_lock_the_owner_out(): void
    {
        $this->fan();
        // One network: five tries a minute, also for the right password.
        for ($i = 0; $i < 5; $i++) {
            $this->onNetwork('10.1.0.1')->assertCode('credentials_wrong', $this->signInWith('fan@example.com', "wrong {$i}"));
        }
        $wait = $this->signInWith('fan@example.com', self::PASSWORD)->assertStatus(429)->json('error');
        $this->assertSame('too_many_attempts', $wait['code']);
        $this->assertEqualsWithDelta(60, $wait['retryAfter'], 1);
        $this->onNetwork('10.9.0.1')->signInWith('fan@example.com', self::PASSWORD)->assertOk();

        // Many blocks of networks: twenty in ten minutes, and then one for each block up to sixty.
        for ($i = 0; $i < 80; $i++) {
            $this->onNetwork("10.2.{$i}.1")->signInWith('fan@example.com', 'wrong');
        }
        $this->onNetwork('10.9.1.1')->assertSame('too_many_attempts', $this->signInWith('fan@example.com', self::PASSWORD)->json('error.code'));
        // Someone else is not held up, and whoever can read the email gets in at once.
        $this->fan(['email' => 'other@example.com']);
        $this->signInWith('other@example.com', self::PASSWORD)->assertOk();
        $this->resetPassword('fan@example.com', self::OTHER)->assertOk();
        $this->travel(601)->seconds();
        $this->onNetwork('10.9.1.1')->signInWith('fan@example.com', self::OTHER)->assertOk();
    }

    public function test_a_block_that_used_up_the_account_still_leaves_a_try_for_others(): void
    {
        $this->fan();
        foreach ([1, 2, 3, 4] as $network) {
            for ($i = 0; $i < 5; $i++) {
                $this->onNetwork("10.1.0.{$network}")->assertCode('credentials_wrong', $this->signInWith('fan@example.com', 'wrong'));
            }
        }
        $wait = $this->onNetwork('10.1.0.5')->signInWith('fan@example.com', 'wrong')->assertStatus(429)->json('error.retryAfter');
        $this->assertEqualsWithDelta(600, $wait, 2);
        $this->onNetwork('10.1.1.1')->signInWith('fan@example.com', self::PASSWORD)->assertOk();
        // A right one does not count, so signing in often is fine.
        for ($i = 0; $i < 10; $i++) {
            $this->signInWith('fan@example.com', self::PASSWORD)->assertOk();
        }
    }

    public function test_one_network_cannot_try_one_password_on_many_addresses(): void
    {
        $tries = function (string $networks, int $from): int {
            $count = 0;
            for ($i = 0; $i < 90; $i++) {
                $count += $this->onNetwork(sprintf($networks, intdiv($i, 15)))->signInWith("fan{$from}{$i}@example.com", 'wrong')->status() === 422 ? 1 : 0;
            }

            return $count;
        };
        config(['fanvoy.sign_in.requests_per_minute' => 1000]);
        $this->assertSame(20, $tries('10.1.0.1', 1));
        $this->assertSame(60, $tries('10.2.0.%d', 2));
        $this->assertSame(60, $tries('2001:db8:1:%x::1', 3));
    }

    public function test_a_reset_signs_every_other_phone_out_and_tells_the_owner(): void
    {
        $me = $this->fan();
        $old = $me->createToken('Old', ['method:password'])->plainTextToken;
        $this->pushToken($me, 'old');
        $theirs = $this->pushToken(User::factory()->create(), 'theirs');
        Event::fake([Changed::class]);
        $answer = $this->resetPassword(' FAN@example.com', self::OTHER)->assertOk();
        $answer->assertExactJson(['token' => $answer->json('token'), 'session' => ['userId' => $me->id, 'method' => 'password', 'hasProfile' => true]]);
        Event::assertDispatched(Changed::class, fn (Changed $e): bool => $e->userIds === [$me->id] && $e->topics === ['profile']);
        foreach ([PasswordChangedMail::class, NewSignInMail::class] as $mail) {
            Mail::assertSent($mail, fn ($m): bool => $m->hasTo('fan@example.com'));
        }
        $this->assertSame([$theirs], PushToken::query()->pluck('token')->all());
        $this->assertSame(['Pixel 9'], $me->tokens()->pluck('name')->all());
        $this->app['auth']->forgetGuards();
        $this->assertCode('not_signed_in', $this->withToken($old)->getJson('/api/v1/auth/session'));
        $this->assertCode('credentials_wrong', $this->signInWith('fan@example.com', self::PASSWORD));
        $this->signInWith('fan@example.com', self::OTHER)->assertOk();
    }

    public function test_a_reset_needs_an_account_and_gives_a_first_password_too(): void
    {
        $this->assertCode('no_account', $this->resetPassword('nobody@example.com', self::OTHER)->assertStatus(404));
        // Without the code the answer is the same as for anyone.
        $this->fan(['password' => null]);
        foreach (['fan@example.com', 'nobody@example.com'] as $email) {
            $body = ['email' => $email, 'password' => self::OTHER, 'challenge' => str_repeat('0', 64), 'code' => '123456'];
            $this->assertCode('code_expired', $this->api(null, 'POST', '/auth/password/reset', $body));
        }
        $this->resetPassword('fan@example.com', self::OTHER)->assertOk();
        $this->signInWith('fan@example.com', self::OTHER)->assertOk();
        $this->assertDatabaseCount('users', 1);
    }

    public function test_one_code_does_one_thing(): void
    {
        $proof = $this->emailed('fan@example.com');
        $body = ['email' => 'fan@example.com', 'password' => self::PASSWORD, ...$proof];
        $this->api(null, 'POST', '/auth/sign-up', $body)->assertOk();
        $this->assertCode('code_expired', $this->api(null, 'POST', '/auth/password/reset', [...$body, 'password' => self::OTHER]));
        $this->assertCode('code_expired', $this->api(null, 'POST', '/auth/sign-up', $body));
        // Nor one for another address.
        $this->fan(['email' => 'victim@example.com']);
        $proof = $this->emailed('mine@example.com');
        $this->assertCode('code_expired', $this->api(null, 'POST', '/auth/password/reset', ['email' => 'victim@example.com', 'password' => self::OTHER, ...$proof]));
        $this->signInWith('victim@example.com', self::PASSWORD)->assertOk();
    }

    public function test_changing_it_keeps_only_this_phone(): void
    {
        $me = $this->fan();
        $here = $me->createToken('Here', ['method:google'])->plainTextToken;
        $me->createToken('There');
        [$mine] = [$this->pushToken($me, 'here'), $this->pushToken($me, 'there')];
        Mail::fake();
        Event::fake([Changed::class]);

        $this->assertCode('invalid', $this->change($here, ['newPassword' => self::OTHER]));
        $this->assertCode('invalid', $this->change($here, ['currentPassword' => self::PASSWORD]));
        $this->assertCode('invalid', $this->change($here, ['currentPassword' => ['x'], 'newPassword' => self::OTHER]));
        $this->assertCode('credentials_wrong', $this->change($here, ['currentPassword' => self::OTHER, 'newPassword' => self::OTHER])->assertStatus(422));
        $this->assertCode('password_weak', $this->change($here, ['currentPassword' => self::PASSWORD, 'newPassword' => 'password123']));
        $this->assertCode('not_signed_in', $this->api(null, 'PUT', '/auth/password', ['currentPassword' => self::PASSWORD, 'newPassword' => self::OTHER]));
        $this->assertSame(2, $me->tokens()->count());
        Mail::assertNothingSent();

        $this->change($here, ['currentPassword' => self::PASSWORD, 'newPassword' => self::OTHER, 'pushToken' => $mine])->assertNoContent();
        $this->assertSame(['Here'], $me->tokens()->pluck('name')->all());
        $this->assertSame([$mine], PushToken::query()->pluck('token')->all());
        Event::assertDispatched(Changed::class, fn (Changed $e): bool => $e->userIds === [$me->id]);
        Mail::assertSent(PasswordChangedMail::class, fn (PasswordChangedMail $m): bool => $m->hasTo('fan@example.com'));
        Mail::assertNotSent(NewSignInMail::class);
        $this->app['auth']->forgetGuards();
        $this->withToken($here)->getJson('/api/v1/auth/session')->assertJsonPath('method', 'google');
        $this->signInWith('fan@example.com', self::OTHER)->assertOk();
    }

    public function test_a_first_password_needs_no_current_one_but_an_address(): void
    {
        $me = $this->fan(['password' => null, 'google_id' => 'g']);
        $this->api($me, 'PUT', '/auth/password', ['newPassword' => self::OTHER])->assertNoContent();
        $this->signInWith('fan@example.com', self::OTHER)->assertOk();
        // From now on it does.
        $this->assertCode('invalid', $this->api($me->refresh(), 'PUT', '/auth/password', ['newPassword' => self::PASSWORD]));
        $this->assertCode('method_unavailable', $this->api($this->fan(['email' => null, 'password' => null]), 'PUT', '/auth/password', ['newPassword' => self::OTHER]));
    }

    public function test_the_current_password_cannot_be_guessed_on_an_unlocked_phone(): void
    {
        $me = $this->fan();
        $wrong = fn (): ?string => $this->api($me, 'PUT', '/auth/password', ['currentPassword' => 'wrong', 'newPassword' => self::OTHER])->json('error.code');
        $counts = [];
        for ($minute = 0; $minute < 6; $minute++) {
            $said = array_map($wrong, range(1, 7));
            $counts[] = count(array_keys($said, 'credentials_wrong', true));
            $this->travel(61)->seconds();
        }
        $this->assertSame([5, 5, 5, 5, 0, 0], $counts);
        $this->travel(1)->hours();
        for ($i = 0; $i < 8; $i++) {
            $this->api($me->refresh(), 'PUT', '/auth/password', ['currentPassword' => self::PASSWORD, 'newPassword' => self::PASSWORD])->assertNoContent();
        }
    }

    public function test_someone_suspended_must_prove_the_password_before_hearing_it(): void
    {
        config(['fanvoy.account_deletion' => false]);
        $me = $this->fan(['suspended_at' => now()]);
        $this->assertCode('credentials_wrong', $this->signInWith('fan@example.com', self::OTHER));
        $this->assertCode('account_suspended', $this->signInWith('fan@example.com', self::PASSWORD)->assertStatus(403));
        $this->assertCode('account_exists', $this->signUp('fan@example.com'));
        $this->assertCode('account_suspended', $this->resetPassword('fan@example.com', self::OTHER));
        Mail::assertNotSent(PasswordChangedMail::class);
        $this->assertCode('account_suspended', $this->api($me, 'PUT', '/auth/password', ['currentPassword' => self::PASSWORD, 'newPassword' => self::OTHER]));
        $this->assertTrue(Hash::check(self::PASSWORD, $me->refresh()->password));
        $me->tokens()->delete();

        // One without a password gets none.
        $other = $this->fan(['email' => 'other@example.com', 'password' => null, 'suspended_at' => now()]);
        $this->assertCode('account_suspended', $this->signUp('other@example.com'));
        $this->assertNull($other->refresh()->password);
        $this->assertDatabaseCount('personal_access_tokens', 0);

        config(['fanvoy.account_deletion' => true]);
        foreach ([$this->signInWith('fan@example.com', self::PASSWORD), $this->resetPassword('fan@example.com', self::OTHER)] as $answer) {
            $this->assertNotNull($answer->json('error.deletionToken'));
            $this->app['auth']->forgetGuards();
            $this->assertCode('not_signed_in', $this->withToken($answer->json('error.deletionToken'))->putJson('/api/v1/auth/password', ['newPassword' => self::OTHER]));
        }
    }

    public function test_the_password_does_not_show_up_in_a_failure_a_session_or_the_routes(): void
    {
        $file = storage_path('framework/testing/errors-'.getmypid().'.log');
        config(['logging.channels.test' => ['driver' => 'single', 'path' => $file], 'logging.default' => 'test']);
        $me = $this->fan();
        // The hash is in the statement that fails.
        DB::unprepared("CREATE FUNCTION test_fail() RETURNS trigger AS \$\$ BEGIN RAISE EXCEPTION 'no %', NEW.password; END \$\$ LANGUAGE plpgsql;
            CREATE TRIGGER test_fail BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION test_fail();");
        $this->assertCode('unknown', $this->api($me, 'PUT', '/auth/password', ['currentPassword' => self::PASSWORD, 'newPassword' => self::OTHER]));
        // And one with every argument in its trace, on a server where PHP keeps them.
        $before = ini_set('zend.exception_ignore_args', '0');
        try {
            app(Accounts::class)->byPassword('fan@example.com', self::OTHER, 'n', 'w');
        } catch (ServiceError $error) {
            report(new RuntimeException('Wrapped', 0, $error));
            $trace = $error->getTraceAsString();
        } finally {
            ini_set('zend.exception_ignore_args', $before);
        }
        $log = (string) file_get_contents($file).$trace;
        unlink($file);
        foreach ([self::PASSWORD, self::OTHER, 'quiet lantern', '$2y$', 'fan@example'] as $private) {
            $this->assertStringNotContainsString($private, $log);
        }

        // A page that redirects back would keep the input in the session.
        Route::middleware('web')->post('/test-form', fn () => request()->validate(['other' => 'required']));
        $this->onNetwork('10.1.0.1')->post('/test-form', ['password' => 'p', 'currentPassword' => 'p', 'newPassword' => 'p', 'kept' => 'p'])->assertRedirect();
        $this->assertSame(['kept' => 'p'], session()->getOldInput());
    }

    public function test_the_emails(): void
    {
        $mail = new PasswordChangedMail(now());
        $mail->assertSeeInText('was set or changed');
        $mail->assertSeeInText('Forgot password');
        foreach ([$mail, new NewSignInMail('Pixel 9', now())] as $one) {
            $one->assertSeeInText(now()->utc()->format('j F Y, H:'));
            $one->assertSeeInText(' UTC');
        }
        // Told after the change. A mail server that fails must not make it look as if nothing happened.
        $me = $this->fan();
        Mail::shouldReceive('to')->andThrow(new RuntimeException('550 fan@example.com'));
        $this->api($me, 'PUT', '/auth/password', ['currentPassword' => self::PASSWORD, 'newPassword' => self::OTHER])->assertNoContent();
        $this->assertTrue(Hash::check(self::OTHER, $me->refresh()->password));
    }

    public function test_an_older_phone_that_signed_in_with_a_code_stays_signed_in(): void
    {
        $token = $this->fan(['password' => null])->createToken('Old', ['method:email'])->plainTextToken;
        $this->withToken($token)->getJson('/api/v1/auth/session')->assertOk()->assertJsonPath('method', 'password')->assertJsonPath('hasPassword', false);
        $body = ['method' => 'email', 'email' => 'fan@example.com', ...$this->emailed('fan@example.com')];
        $this->assertCode('method_unavailable', $this->api(null, 'POST', '/auth/sign-in', $body)->assertStatus(409));
        $this->assertDatabaseHas('email_codes', ['email_hash' => EmailCodes::addressHash('fan@example.com')]);
    }
}
