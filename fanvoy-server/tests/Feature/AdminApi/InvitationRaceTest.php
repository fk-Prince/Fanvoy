<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Domain\Admin\AdminAccounts;
use App\Domain\Admin\Invitations;
use App\Models\Admin;
use Closure;
use Illuminate\Support\Facades\DB;
use Symfony\Component\Process\Process;

/** Two real processes at the same moment. Their rows must be committed, so this test cleans up by itself. */
class InvitationRaceTest extends AdminApiTestCase
{
    /** @var array<string> no transaction around the test */
    protected array $connectionsToTransact = [];

    protected function tearDown(): void
    {
        $this->assertStringStartsWith('fanvoy_test', DB::connection()->getDatabaseName());
        DB::statement('TRUNCATE admins, admin_invitations, moderation_actions CASCADE');
        parent::tearDown();
    }

    /**
     * Does `$first` here, starts the process, waits until the database makes it wait for us, and only then commits.
     *
     * @param  array<string>  $arguments
     */
    private function meet(Closure $first, array $arguments): string
    {
        $process = new Process([PHP_BINARY, __DIR__.'/invitation-process.php', ...$arguments], base_path(), [
            'APP_ENV' => 'testing', 'DB_DATABASE' => DB::connection()->getDatabaseName(), 'BROADCAST_CONNECTION' => 'null',
            'EXPO_PUSH_ENABLED' => 'false', 'QUEUE_CONNECTION' => 'sync', 'CACHE_STORE' => 'array', 'BCRYPT_ROUNDS' => '4',
        ], null, 30);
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

        return (string) preg_replace('/^.*\s/s', '', trim($process->getOutput()));
    }

    public function test_an_invitation_works_once_also_at_the_same_moment(): void
    {
        $code = Invitations::make(null, 'nia@example.com', 'moderator', 'x')['code'];
        $this->assertSame('not_found', $this->meet(fn () => Invitations::accept($code, 'First', self::PASSWORD), ['accept', $code, 'Second']));
        $this->assertSame(['First'], Admin::query()->pluck('name')->all());
    }

    public function test_two_owners_who_deactivate_each_other_do_not_both_go(): void
    {
        [$a, $b] = [$this->admin('owner'), $this->admin('owner')];
        $this->assertSame('not_signed_in', $this->meet(fn () => AdminAccounts::deactivate($a, $b->id, 'At the same moment'), ['deactivate', $b->id, $a->id]));
        $this->assertSame([$a->id], Admin::query()->whereNull('deactivated_at')->pluck('id')->all());
    }
}
