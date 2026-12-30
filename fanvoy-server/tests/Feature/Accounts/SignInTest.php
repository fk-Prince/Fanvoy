<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\EmailCodes;
use App\Domain\Accounts\NewSignInMail;
use App\Domain\Accounts\SignInCodeMail;
use App\Events\Changed;
use App\Models\PushToken;
use App\Models\User;
use App\Support\Network;
use Illuminate\Database\DeadlockException;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\PersonalAccessToken;
use PDOException;
use RuntimeException;
use Tests\TestCase;

class SignInTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // The limit per IP has its own test.
        $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.'.random_int(1, 250)]);
    }

    /** @var array<string, string> the newest for each address */
    private array $challenges = [];

    private function askCode(string $email): string
    {
        Mail::fake();
        $answer = $this->api(null, 'POST', '/auth/email-code', ['email' => $email])->assertOk();
        $this->challenges[EmailCodes::normalize($email)] = $answer->json('challenge');
        $answer->assertExactJson(['challenge' => $answer->json('challenge')]);
        $code = '';
        Mail::assertSent(SignInCodeMail::class, function (SignInCodeMail $mail) use (&$code, $email): bool {
            $code = $mail->code;

            return $mail->hasTo(EmailCodes::normalize($email));
        });

        return $code;
    }

    private function useCode(string $email, string $code, ?string $challenge = null, string $path = '/auth/sign-up'): TestResponse
    {
        $challenge ??= $this->challenges[EmailCodes::normalize($email)] ?? str_repeat('0', 64);

        return $this->api(null, 'POST', $path, ['email' => $email, 'password' => 'violet kettle 42', 'challenge' => $challenge, 'code' => $code, 'deviceName' => 'Pixel 9']);
    }

    private static function wrong(string $code): string
    {
        return $code === '000000' ? '000001' : '000000';
    }

    public function test_a_code_and_a_password_make_an_account_once(): void
    {
        $code = $this->askCode(' New.Fan@Example.com ');
        $this->assertMatchesRegularExpression('/^\d{6}$/', $code);
        $answer = $this->useCode('new.fan@example.com', $code)->assertOk();
        $user = User::query()->sole();
        $answer->assertExactJson(['token' => $answer->json('token'), 'session' => ['userId' => $user->id, 'method' => 'password', 'hasProfile' => false]]);
        $this->assertSame('new.fan@example.com', $user->email);

        $token = PersonalAccessToken::query()->sole();
        $this->assertSame('Pixel 9', $token->name);
        $this->assertEqualsWithDelta(now()->addDays(90)->getTimestamp(), $token->expires_at->getTimestamp(), 5);
        $this->withToken($answer->json('token'))->getJson('/api/v1/auth/session')->assertExactJson([...$answer->json('session'), 'hasPassword' => true]);

        $this->assertCode('code_expired', $this->useCode('new.fan@example.com', $code));
        $this->travel(61)->seconds();
        $this->assertCode('account_exists', $this->useCode('NEW.fan@example.com', $this->askCode('new.fan@example.com'))->assertStatus(409));
        $this->assertSame($user->id, User::query()->sole()->id);
    }

    public function test_the_email_holds_the_code_and_the_table_holds_neither_code_nor_address(): void
    {
        $code = $this->askCode('fan@example.com');
        $mail = new SignInCodeMail($code);
        $mail->assertSeeInText($code);
        // On a line of its own, where scripts/last-code.ps1 looks for it.
        $this->assertMatchesRegularExpression("/^{$code}\\s*$/m", $mail->render());
        $mail->assertSeeInText('If you did not ask for this code');
        $this->assertStringNotContainsString($code, $mail->envelope()->subject);
        $row = json_encode(DB::table('email_codes')->sole());
        $this->assertStringNotContainsString($code, $row);
        $this->assertStringNotContainsString('fan@example', $row);
        $this->assertStringNotContainsString($this->challenges['fan@example.com'], $row);
    }

    public function test_the_answer_does_not_tell_whether_an_account_exists(): void
    {
        User::factory()->create(['email' => 'known@example.com']);
        User::factory()->create(['email' => 'suspended@example.com', 'suspended_at' => now()]);
        foreach (['known@example.com', 'unknown@example.com', 'suspended@example.com'] as $email) {
            $this->askCode($email);
        }
        // Also for guesses.
        foreach (['known@example.com', 'unknown@example.com'] as $email) {
            $this->assertCode('code_expired', $this->useCode("x{$email}", '123456'));
        }
    }

    public function test_five_wrong_tries_end_a_code_even_for_the_right_one(): void
    {
        $code = $this->askCode('fan@example.com');
        for ($i = 0; $i < 5; $i++) {
            $this->assertCode('code_wrong', $this->useCode('fan@example.com', self::wrong($code))->assertStatus(422));
        }
        $this->assertCode('too_many_attempts', $this->useCode('fan@example.com', $code)->assertStatus(429));
        $this->assertDatabaseCount('users', 0);
    }

    public function test_a_code_runs_out_after_ten_minutes(): void
    {
        $code = $this->askCode('fan@example.com');
        $this->travel(601)->seconds();
        $this->assertCode('code_expired', $this->useCode('fan@example.com', $code));
    }

    public function test_a_code_only_works_for_its_own_address(): void
    {
        $code = $this->askCode('a@example.com');
        $this->travel(1)->seconds();
        $other = $this->askCode('b@example.com');
        if ($code !== $other) {
            $this->assertCode('code_wrong', $this->useCode('b@example.com', $code));
        }
        $this->useCode('a@example.com', $code)->assertOk();
    }

    public function test_one_code_a_minute_and_five_an_hour_and_the_wait_is_told(): void
    {
        Mail::fake();
        User::factory()->create(['email' => 'known@example.com']);
        User::factory()->create(['email' => 'suspended@example.com', 'suspended_at' => now()]);
        $this->freezeSecond();
        $answers = [];
        foreach (['known@example.com', 'suspended@example.com', 'unknown@example.com'] as $i => $email) {
            $this->withServerVariables(['REMOTE_ADDR' => "10.2.{$i}.1"]);
            $start = now();
            $said = [];
            // Two at once, then one a minute until the hour is used up.
            foreach ([0, 20, 60, 120, 180, 240, 260, 300, 3599, 3600, 3659, 3660] as $second) {
                $this->travelTo($start->copy()->addSeconds($second));
                $answer = $this->api(null, 'POST', '/auth/email-code', ['email' => $email]);
                $said[$second] = $answer->status() === 200 ? 'sent' : $answer->assertStatus(429)->json('error');
            }
            $wait = fn (int $seconds): array => ['code' => 'too_many_attempts', 'retryAfter' => $seconds];
            $this->assertSame([
                0 => 'sent', 20 => $wait(40), 60 => 'sent', 120 => 'sent', 180 => 'sent', 240 => 'sent',
                260 => $wait(3340), 300 => $wait(3300), 3599 => $wait(1), 3600 => 'sent', 3659 => $wait(1), 3660 => 'sent',
            ], $said);
            $answers[] = $said;
            $this->travelTo($start);
        }
        // Whether there is an account, and in what state, makes no difference.
        $this->assertSame($answers[0], $answers[1]);
        $this->assertSame($answers[0], $answers[2]);
        Mail::assertSentCount(21);
    }

    public function test_a_stranger_cannot_use_up_or_guess_someones_code(): void
    {
        $code = $this->askCode('fan@example.com');
        $mine = $this->challenges['fan@example.com'];
        $this->withServerVariables(['REMOTE_ADDR' => '10.3.0.1']);
        // The stranger is not held up by the owner's request, gets a challenge of their own, and wastes only that.
        $theirs = $this->askCode('fan@example.com');
        $stranger = $this->challenges['fan@example.com'];
        $this->assertNotSame($mine, $stranger);
        for ($i = 0; $i < 5; $i++) {
            $this->assertCode('code_wrong', $this->useCode('fan@example.com', self::wrong($theirs), $stranger));
        }
        $this->assertCode('too_many_attempts', $this->useCode('fan@example.com', $theirs, $stranger));
        // The right code is worth nothing without its challenge.
        $this->assertCode('code_expired', $this->useCode('fan@example.com', $code, str_repeat('0', 64)));
        $this->assertCode('code_expired', $this->useCode('other@example.com', $code, $mine));

        $this->withServerVariables(['REMOTE_ADDR' => '10.3.0.2']);
        $this->useCode('fan@example.com', $code, $mine)->assertOk();
    }

    public function test_after_many_wrong_guesses_a_day_each_code_allows_one_try(): void
    {
        config(['fanvoy.sign_in.wrong_codes_per_day' => 5]);
        $code = $this->askCode('fan@example.com');
        for ($i = 0; $i < 5; $i++) {
            $this->assertCode('code_wrong', $this->useCode('fan@example.com', self::wrong($code)));
        }
        $this->withServerVariables(['REMOTE_ADDR' => '10.4.0.1']);
        $code = $this->askCode('fan@example.com');
        $this->assertCode('code_wrong', $this->useCode('fan@example.com', self::wrong($code)));
        $this->assertCode('too_many_attempts', $this->useCode('fan@example.com', $code));
        // Whoever reads the email still gets in.
        $this->withServerVariables(['REMOTE_ADDR' => '10.4.0.2']);
        $this->useCode('fan@example.com', $this->askCode('fan@example.com'))->assertOk();
        // The next day everything is as before.
        $this->travel(25)->hours();
        $code = $this->askCode('fan@example.com');
        $this->assertCode('code_wrong', $this->useCode('fan@example.com', self::wrong($code)));
        $this->useCode('fan@example.com', $code, null, '/auth/password/reset')->assertOk();
    }

    public function test_one_inbox_gets_a_limited_number_of_emails_whatever_the_spelling_and_network(): void
    {
        Mail::fake();
        $ask = function (string $email, string $ip): bool {
            $this->withServerVariables(['REMOTE_ADDR' => $ip]);

            return $this->api(null, 'POST', '/auth/email-code', ['email' => $email])->status() === 200;
        };
        $this->assertTrue($ask('v.ictim@gmail.com', '10.5.0.1'));
        $this->assertFalse($ask('victim+1@gmail.com', '10.5.0.1'));
        $sent = 1;
        for ($i = 0; $i < 30; $i++) {
            $sent += $ask("victim+{$i}@googlemail.com", "10.6.{$i}.1") ? 1 : 0;
        }
        $this->assertSame(31, $sent);
        for ($i = 100; $i < 130; $i++) {
            $sent += $ask("victim+{$i}@googlemail.com", "10.6.{$i}.1") ? 1 : 0;
        }
        $this->assertSame(40, $sent);
        // The code went to the address as it was typed, and another person with the same name elsewhere is not affected.
        Mail::assertSent(SignInCodeMail::class, fn (SignInCodeMail $m): bool => $m->hasTo('victim+3@googlemail.com'));
        $this->assertTrue($ask('victim@example.com', '10.6.250.1'));
    }

    public function test_one_provider_customer_cannot_use_up_the_emails_or_keep_someone_out(): void
    {
        Mail::fake();
        $ask = function (string $ip, string $email): TestResponse {
            $this->withServerVariables(['REMOTE_ADDR' => $ip]);

            return $this->api(null, 'POST', '/auth/email-code', ['email' => $email]);
        };
        // 200 networks of one block, each with its own address: ten emails, and an honest person still gets theirs.
        foreach (['2001:db8:1:%x::1', '10.8.0.%d'] as $networks) {
            $sent = 0;
            for ($i = 0; $i < 200; $i++) {
                $sent += $ask(sprintf($networks, $i), "x{$i}@example.org")->status() === 200 ? 1 : 0;
            }
            $this->assertSame(10, $sent);
            $this->travel(61)->seconds();
        }

        // Three of them fill the hour of one address. Its owner still gets one code, the block does not.
        for ($round = 0; $round < 5; $round++) {
            foreach ([1, 2, 3] as $i) {
                $ask("2001:db8:2:{$i}::1", 'fan@example.com')->assertOk();
            }
            $this->travel(61)->seconds();
        }
        $refused = $ask('2001:db8:2:4::1', 'fan@example.com')->assertStatus(429)->json('error.retryAfter');
        $this->assertEqualsWithDelta(3600 - 5 * 61, $refused, 2);
        // Trying on does not use up what is left for the owner.
        for ($i = 0; $i < 60; $i++) {
            $ask('2001:db8:2:'.dechex($i + 16).'::1', 'fan@example.com')->assertStatus(429);
        }
        $ask('10.9.0.1', 'fan@example.com')->assertOk();
        $this->travel(61)->seconds();
        $ask('10.9.0.1', 'fan@example.com')->assertStatus(429);
    }

    public function test_what_the_server_limit_refuses_does_not_count_for_the_address(): void
    {
        config(['fanvoy.sign_in.emails_per_minute' => 1]);
        Mail::fake();
        for ($minute = 0; $minute < 8; $minute++) {
            $this->withServerVariables(['REMOTE_ADDR' => '10.10.0.1']);
            $this->api(null, 'POST', '/auth/email-code', ['email' => "other{$minute}@example.com"])->assertOk();
            $this->withServerVariables(['REMOTE_ADDR' => '10.11.0.1']);
            for ($i = 0; $i < 3; $i++) {
                $wait = $this->api(null, 'POST', '/auth/email-code', ['email' => 'fan@example.com'])->assertStatus(429)->json('error.retryAfter');
                $this->assertLessThanOrEqual(60, $wait);
            }
            $this->travel(61)->seconds();
        }
        $this->api(null, 'POST', '/auth/email-code', ['email' => 'fan@example.com'])->assertOk();
    }

    public function test_one_ipv6_home_counts_as_one(): void
    {
        config(['fanvoy.sign_in.requests_per_minute' => 10]);
        Mail::fake();
        $sent = 0;
        for ($i = 0; $i < 20; $i++) {
            $this->withServerVariables(['REMOTE_ADDR' => '2001:db8:1:2::'.dechex($i + 1)]);
            $sent += $this->api(null, 'POST', '/auth/email-code', ['email' => "fan{$i}@example.com"])->status() === 200 ? 1 : 0;
        }
        $this->assertSame(10, $sent);
        $of = fn (string $ip): string => Network::of(Request::create('/', server: ['REMOTE_ADDR' => $ip]));
        $this->assertNotSame($of('2001:db8:1:2::1'), $of('2001:db8:1:3::1'));
        $this->assertNotSame($of('10.0.0.1'), $of('10.0.0.2'));
        $this->assertSame($of('10.0.0.1'), $of('::ffff:10.0.0.1'));
        $this->assertStringNotContainsString('10.0.0.1', $of('10.0.0.1'));
    }

    public function test_the_whole_server_has_a_limit_and_says_so_in_the_log_once(): void
    {
        config(['fanvoy.sign_in.emails_per_minute' => 3]);
        Mail::fake();
        Log::spy();
        for ($i = 0; $i < 6; $i++) {
            $this->withServerVariables(['REMOTE_ADDR' => "10.7.0.{$i}"]);
            $answer = $this->api(null, 'POST', '/auth/email-code', ['email' => "fan{$i}@example.com"]);
            $i < 3 ? $answer->assertOk() : $answer->assertStatus(429)->assertJsonPath('error.code', 'too_many_attempts');
        }
        Mail::assertSentCount(3);
        Log::shouldHaveReceived('warning')->once();
        $this->travel(61)->seconds();
        $this->api(null, 'POST', '/auth/email-code', ['email' => 'later@example.com'])->assertOk();
    }

    public function test_one_phone_connection_cannot_ask_without_end(): void
    {
        config(['fanvoy.sign_in.requests_per_minute' => 10]);
        Mail::fake();
        for ($i = 0; $i < 10; $i++) {
            $this->api(null, 'POST', '/auth/email-code', ['email' => "fan{$i}@example.com"])->assertOk();
        }
        $answer = $this->api(null, 'POST', '/auth/email-code', ['email' => 'more@example.com'])->assertStatus(429);
        $answer->assertExactJson(['error' => ['code' => 'too_many_attempts', 'retryAfter' => $answer->json('error.retryAfter')]]);
        $this->assertEqualsWithDelta(60, $answer->json('error.retryAfter'), 1);
    }

    public function test_a_mail_server_that_fails_is_told_honestly_and_logged_without_the_address(): void
    {
        Log::spy();
        Mail::shouldReceive('to')->andThrow(new RuntimeException('550 no such user fan@example.com'));
        $this->assertCode('unknown', $this->api(null, 'POST', '/auth/email-code', ['email' => 'fan@example.com']));
        Log::shouldHaveReceived('error')->once()->withArgs(fn (string $m, array $c): bool => ! str_contains($m.json_encode($c), 'fan@example'));
    }

    public function test_database_errors_are_logged_without_the_values_however_they_arrive(): void
    {
        $file = storage_path('framework/testing/errors-'.getmypid().'.log');
        config(['logging.channels.test' => ['driver' => 'single', 'path' => $file], 'logging.default' => 'test']);
        $me = User::factory()->create();
        // Only a failure of the kind that the framework turns into a DeadlockException.
        DB::unprepared("CREATE FUNCTION test_deadlock() RETURNS trigger AS \$\$ BEGIN RAISE EXCEPTION 'deadlock detected' USING errcode = '40P01'; END \$\$ LANGUAGE plpgsql;
            CREATE TRIGGER test_deadlock BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION test_deadlock();");
        $this->assertCode('unknown', $this->api($me, 'PUT', '/profile', [
            'displayName' => 'Secret Name', 'birthDate' => '1987-06-05', 'homeCity' => 'Secretville', 'homeCountry' => null, 'languages' => [],
            'bio' => 'call me', 'style' => null, 'favoriteArtistIds' => [], 'gender' => null,
        ]));
        $query = new QueryException('pgsql', 'select ?', ['Secret Name'], new PDOException('SQLSTATE[23505] Key (name)=(Secret Name) already exists'));
        report($query);
        report(new RuntimeException("Wrapped: {$query->getMessage()}", 0, new RuntimeException('Twice Secret Name', 0, $query)));
        report(new DeadlockException('Secret Name'));
        $log = (string) file_get_contents($file);
        unlink($file);
        $this->assertSame(4, substr_count($log, 'Database error'));
        $this->assertStringContainsString('update', $log);
        foreach (['1987', 'Secret'] as $private) {
            $this->assertStringNotContainsString($private, $log);
        }
        // Everything else is still logged in full.
        Log::spy();
        report(new RuntimeException('something else'));
        Log::shouldHaveReceived('error')->once();
    }

    public function test_every_phone_is_listed_and_can_be_signed_out(): void
    {
        [$me, $other] = User::factory()->count(2)->create();
        $here = $me->createToken('Here', ['method:email'], now()->addDay())->plainTextToken;
        $me->createToken('There', ['method:email'], now()->addDay());
        $me->createToken('Old', ['method:email'], now()->subDay());
        $other->createToken('Theirs');
        $ask = function (string $method, array $body = []) use ($here): TestResponse {
            $this->app['auth']->forgetGuards();

            return $this->withToken($here)->json($method, '/api/v1/auth/sessions', $body);
        };
        $push = fn (User $user, string $name) => PushToken::query()->create(['user_id' => $user->id, 'token' => "ExponentPushToken[{$name}]", 'platform' => 'ios']);
        [$push($me, 'here'), $push($me, 'there'), $push($other, 'theirs')];

        $list = $ask('GET')->assertOk()->json();
        $this->assertSame([['There', false], ['Here', true]], array_map(fn (array $s): array => [$s['name'], $s['isCurrent']], $list));
        $this->assertSame(['id', 'name', 'createdAt', 'lastUsedAt', 'isCurrent'], array_keys($list[0]));
        $this->assertNull($list[0]['lastUsedAt']);

        $this->assertCode('invalid', $ask('DELETE', ['keepCurrent' => 'yes']));
        Event::fake([Changed::class]);
        $ask('DELETE', ['keepCurrent' => true, 'pushToken' => 'ExponentPushToken[here]'])->assertNoContent();
        Event::assertDispatched(Changed::class, fn (Changed $e): bool => $e->userIds === [$me->id]);
        $this->assertSame(['Here'], $me->tokens()->pluck('name')->all());
        $this->assertEqualsCanonicalizing(['ExponentPushToken[here]', 'ExponentPushToken[theirs]'], PushToken::query()->pluck('token')->all());

        $ask('DELETE')->assertNoContent();
        $this->assertCode('not_signed_in', $ask('GET'));
        $this->assertSame(1, $other->tokens()->count());
        $this->assertSame(['ExponentPushToken[theirs]'], PushToken::query()->pluck('token')->all());
        $this->assertCode('not_signed_in', $this->api(null, 'DELETE', '/auth/sessions'));
    }

    public function test_the_owner_is_told_about_a_new_sign_in(): void
    {
        $this->useCode('fan@example.com', $this->askCode('fan@example.com'))->assertOk();
        Mail::assertNotSent(NewSignInMail::class);
        $this->travel(61)->seconds();
        $this->useCode('fan@example.com', $this->askCode('fan@example.com'), null, '/auth/password/reset')->assertOk();
        Mail::assertSent(NewSignInMail::class, fn (NewSignInMail $m): bool => $m->hasTo('fan@example.com') && $m->device === 'Pixel 9');

        $mail = new NewSignInMail('Call https://evil.example/x now!', now());
        $mail->assertDontSeeInText('evil.example');
        $mail->assertSeeInText('signs out every other phone');
        // A mail server that fails does not keep anyone out.
        $this->travel(61)->seconds();
        $code = $this->askCode('fan@example.com');
        Mail::shouldReceive('to')->andThrow(new RuntimeException('550 fan@example.com'));
        $this->useCode('fan@example.com', $code, null, '/auth/password/reset')->assertOk();
    }

    public function test_bad_input(): void
    {
        foreach ([[], ['email' => 'nope'], ['email' => ['a@example.com']], ['email' => "a@example.com\nBcc: b@example.com"], ['email' => str_repeat('a', 250).'@example.com']] as $body) {
            $this->assertCode('invalid', $this->api(null, 'POST', '/auth/email-code', $body)->assertStatus(422));
        }
        $this->withServerVariables(['REMOTE_ADDR' => '10.1.0.1']);
        $good = ['email' => 'fan@example.com', 'password' => 'violet kettle 42', 'challenge' => str_repeat('0', 64), 'code' => '123456', 'deviceName' => 'x'];
        foreach ([['password' => null], ['password' => ['x']], ['password' => 12345678], ['code' => '12345'], ['code' => 123456], ['code' => ['1']], ['challenge' => null], ['challenge' => 'short'], ['challenge' => ['x']], ['email' => null], ['deviceName' => ['x']]] as $change) {
            $this->assertCode('invalid', $this->api(null, 'POST', '/auth/sign-up', [...$good, ...$change]));
            $this->assertCode('invalid', $this->api(null, 'POST', '/auth/password/reset', [...$good, ...$change]));
        }
        $good = ['method' => 'password', 'email' => 'fan@example.com', 'password' => 'violet kettle 42', 'deviceName' => 'x'];
        foreach ([['method' => 'x'], ['method' => null], ['password' => null], ['password' => ['x']], ['email' => 'nope'], ['deviceName' => ['x']]] as $change) {
            $this->assertCode('invalid', $this->api(null, 'POST', '/auth/sign-in', [...$good, ...$change]));
        }
    }

    public function test_a_suspended_person_cannot_sign_in(): void
    {
        User::factory()->create(['email' => 'fan@example.com', 'suspended_at' => now()]);
        config(['fanvoy.account_deletion' => true]);
        $answer = $this->useCode('fan@example.com', $this->askCode('fan@example.com'))->assertStatus(403)->assertJsonPath('error.code', 'account_suspended');
        $this->assertCode('not_signed_in', $this->withToken($answer->json('error.deletionToken'))->getJson('/api/v1/auth/session'));
    }

    public function test_only_configured_methods_are_offered(): void
    {
        config(['fanvoy.sign_in.google_client_ids' => [], 'fanvoy.sign_in.apple_client_ids' => []]);
        $this->api(null, 'GET', '/auth/methods')->assertExactJson(['methods' => ['password']]);
        // `email` is what older apps send for a code without a password.
        foreach (['google', 'apple', 'email'] as $method) {
            $this->assertCode('method_unavailable', $this->api(null, 'POST', '/auth/sign-in', ['method' => $method, 'idToken' => 'x', 'deviceName' => 'x'])->assertStatus(409));
        }
        config(['fanvoy.sign_in.google_client_ids' => ['id']]);
        $this->api(null, 'GET', '/auth/methods')->assertExactJson(['methods' => ['password', 'google']]);
    }

    public function test_a_live_server_that_only_logs_mail_sends_no_codes(): void
    {
        config(['mail.default' => 'log']);
        $this->app['env'] = 'production';
        $this->api(null, 'GET', '/auth/methods')->assertExactJson(['methods' => ['password']]);
        $this->assertCode('method_unavailable', $this->api(null, 'POST', '/auth/email-code', ['email' => 'fan@example.com']));
        $this->assertDatabaseCount('email_codes', 0);
    }

    public function test_signing_out_ends_this_phone_only(): void
    {
        [$me, $other] = User::factory()->count(2)->create();
        $here = $me->createToken('here', ['method:email'])->plainTextToken;
        $me->createToken('there');
        foreach ([[$me, 'ExponentPushToken[here]'], [$me, 'ExponentPushToken[there]'], [$other, 'ExponentPushToken[other]']] as [$user, $token]) {
            PushToken::query()->create(['user_id' => $user->id, 'token' => $token, 'platform' => 'ios']);
        }
        $this->app['auth']->forgetGuards();
        $this->withToken($here)->postJson('/api/v1/auth/sign-out', ['pushToken' => 'ExponentPushToken[here]'])->assertNoContent();
        $this->app['auth']->forgetGuards();
        $this->assertCode('not_signed_in', $this->withToken($here)->getJson('/api/v1/auth/session')->assertStatus(401));
        $this->assertSame(['there'], $me->tokens()->pluck('name')->all());

        $this->api($me, 'POST', '/auth/sign-out', ['pushToken' => 'ExponentPushToken[other]'])->assertNoContent();
        $this->assertEqualsCanonicalizing(['ExponentPushToken[there]', 'ExponentPushToken[other]'], PushToken::query()->pluck('token')->all());
        $this->api($me, 'POST', '/auth/sign-out')->assertNoContent();
        $this->assertCode('invalid', $this->api($me, 'POST', '/auth/sign-out', ['pushToken' => ['x']]));
    }

    public function test_sessions(): void
    {
        $this->assertCode('not_signed_in', $this->api(null, 'GET', '/auth/session'));
        $this->assertCode('not_signed_in', $this->api(null, 'POST', '/auth/sign-out'));
        $user = User::factory()->create();
        $this->api($user, 'GET', '/auth/session')->assertExactJson(['userId' => $user->id, 'method' => 'password', 'hasProfile' => true, 'hasPassword' => false]);
        $user->update(['suspended_at' => now()]);
        $this->assertCode('account_suspended', $this->api($user, 'GET', '/auth/session'));
        $user->update(['suspended_at' => null]);
        $old = $user->createToken('old', ['method:email'], now()->addDays(90))->plainTextToken;
        $this->travel(91)->days();
        $this->app['auth']->forgetGuards();
        $this->assertCode('not_signed_in', $this->withToken($old)->getJson('/api/v1/auth/session'));
    }

    public function test_quoting_an_address_is_no_way_around_the_limits_of_an_inbox(): void
    {
        Mail::fake();
        $statuses = array_map(
            fn (string $email): int => $this->api(null, 'POST', '/auth/email-code', ['email' => $email])->status(),
            ['john@example.com', '"john"@example.com', '"j\ohn"@example.com', '"john+x"@example.com'],
        );
        $this->assertSame([200, 429, 429, 429], $statuses);
    }
}
