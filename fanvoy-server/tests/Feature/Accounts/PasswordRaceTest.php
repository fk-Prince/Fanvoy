<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\Accounts;
use App\Domain\Accounts\EmailCodes;
use App\Domain\Accounts\Passwords;
use App\Domain\Accounts\SignInCodeMail;
use App\Models\User;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Process\Process;
use Tests\TestCase;

/** Two phones at the same moment, in two real processes. Their rows must be committed, so this test cleans up by itself. */
class PasswordRaceTest extends TestCase
{
    private const string EMAIL = 'fan@example.com';

    private const string OLD = 'violet kettle 42';

    private const string NEW = 'quiet lantern 77';

    /** @var array<string> no transaction around the test */
    protected array $connectionsToTransact = [];

    private Accounts $accounts;

    protected function setUp(): void
    {
        parent::setUp();
        $this->accounts = $this->app->make(Accounts::class);
        Mail::fake();
    }

    protected function tearDown(): void
    {
        $this->assertStringStartsWith('fanvoy_test', DB::connection()->getDatabaseName());
        DB::statement('TRUNCATE users, personal_access_tokens, email_codes CASCADE');
        parent::tearDown();
    }

    private function fan(): User
    {
        return User::factory()->create(['email' => self::EMAIL, 'password' => Passwords::hash(self::OLD)]);
    }

    /** @return array{string, string} challenge and code */
    private function code(string $network): array
    {
        $challenge = $this->app->make(EmailCodes::class)->send(self::EMAIL, $network, $network);

        return [$challenge, Mail::sent(SignInCodeMail::class)->last()->code];
    }

    /**
     * Does `$first` here, starts the process, waits until the database makes it wait for us, and only then commits.
     *
     * @param  array<string>  $arguments
     */
    private function meet(Closure $first, array $arguments): string
    {
        $process = new Process([PHP_BINARY, __DIR__.'/account-process.php', ...$arguments], base_path(), [
            'APP_ENV' => 'testing', 'DB_DATABASE' => DB::connection()->getDatabaseName(), 'BROADCAST_CONNECTION' => 'null', 'BCRYPT_ROUNDS' => '4',
            'EXPO_PUSH_ENABLED' => 'false', 'QUEUE_CONNECTION' => 'sync', 'CACHE_STORE' => 'array', 'MAIL_MAILER' => 'array',
            'SUSPENSION_KEY' => (string) config('fanvoy.safety.suspension_key'), 'ACCOUNT_DELETION' => 'false',
        ], null, 30);
        $waits = false;
        DB::beginTransaction();
        try {
            $first();
            $process->start();
            $until = microtime(true) + 20;
            do {
                usleep(50_000);
                DB::select('SELECT pg_stat_clear_snapshot()');
                $waits = (bool) DB::scalar("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
            } while (! $waits && $process->isRunning() && microtime(true) < $until);
        } finally {
            DB::commit();
        }
        $process->wait();
        $this->assertTrue($waits, 'The process did not wait: '.$process->getOutput().$process->getErrorOutput());

        return (string) collect(preg_split('/\s+/', trim($process->getOutput())))->last();
    }

    private function reset(): Closure
    {
        [$challenge, $code] = $this->code('here');

        return fn () => $this->accounts->resetPassword(self::EMAIL, self::NEW, $challenge, $code);
    }

    private function assertPassword(string $password): void
    {
        $this->assertTrue(Hash::check($password, User::query()->sole()->password));
    }

    public function test_of_two_sign_ups_one_makes_the_account(): void
    {
        [$challenge, $code] = $this->code('here');
        $theirs = $this->code('there');
        $first = fn () => $this->accounts->signUp(self::EMAIL, self::OLD, $challenge, $code);
        $this->assertSame('account_exists', $this->meet($first, ['sign-up', self::EMAIL, self::NEW, ...$theirs]));
        $this->assertPassword(self::OLD);
    }

    public function test_a_sign_up_during_a_reset_of_an_account_without_a_password(): void
    {
        $this->fan()->update(['password' => null]);
        $theirs = $this->code('there');
        $this->assertSame('account_exists', $this->meet($this->reset(), ['sign-up', self::EMAIL, self::OLD, ...$theirs]));
        $this->assertPassword(self::NEW);
    }

    public function test_the_old_password_gets_nobody_in_during_a_reset(): void
    {
        $user = $this->fan();
        $this->assertSame('credentials_wrong', $this->meet($this->reset(), ['sign-in', self::EMAIL, self::OLD]));
        $this->assertSame(0, $user->tokens()->count());
    }

    public function test_a_phone_that_a_reset_signs_out_cannot_change_the_password_back(): void
    {
        $token = $this->fan()->createToken('Stolen')->plainTextToken;
        $this->assertSame('not_signed_in', $this->meet($this->reset(), ['change', $token, self::OLD, self::OLD]));
        $this->assertPassword(self::NEW);
    }

    public function test_a_suspension_at_the_same_moment_wins(): void
    {
        $user = $this->fan();
        $token = $user->createToken('Mine')->plainTextToken;
        $suspend = fn () => User::query()->whereKey($user->id)->update(['suspended_at' => now()]);
        $lift = fn () => User::query()->whereKey($user->id)->update(['suspended_at' => null]);
        $this->assertSame('account_suspended', $this->meet($suspend, ['sign-in', self::EMAIL, self::OLD]));
        $lift();
        $this->assertSame('account_suspended', $this->meet($suspend, ['change', $token, self::OLD, self::NEW]));
        $lift();
        $this->assertSame('account_suspended', $this->meet($suspend, ['reset', self::EMAIL, self::NEW, ...$this->code('there')]));
        $this->assertPassword(self::OLD);
        $this->assertSame(0, $user->tokens()->where('name', 'Process')->count());
    }
}
