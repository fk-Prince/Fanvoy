<?php

declare(strict_types=1);

namespace Tests\Feature\Safety;

use App\Domain\Safety\Blocking;
use App\Domain\Safety\Reporting;
use App\Domain\Safety\ReportTarget;
use App\Models\Block;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;
use Tests\TestCase;

/** Two actions, such as a report and a deletion, in two real processes. Their rows must be committed, so this test cleans up by itself. */
class ReportRaceTest extends TestCase
{
    /** @var array<string> no transaction around the test */
    protected array $connectionsToTransact = [];

    private User $me;

    private Message $photo;

    protected function setUp(): void
    {
        parent::setUp();
        [$ana, $this->me] = User::factory()->count(2)->create()->all();
        $group = $this->group($this->concert(), $ana, [$this->me]);
        $this->photo = Message::query()->create([
            'id' => (string) Str::uuid(), 'group_id' => $group->id, 'sender_id' => $ana->id, 'text' => '', 'sent_at' => now(),
            'media_kind' => 'photo', 'media_path' => 'chat/race.jpg', 'media_width' => 40, 'media_height' => 30,
        ]);
    }

    protected function tearDown(): void
    {
        $this->assertStringStartsWith('fanvoy_test', DB::connection()->getDatabaseName());
        DB::statement('TRUNCATE users, artists, venues, concerts, reports CASCADE');
        parent::tearDown();
    }

    /**
     * Does `$first` here, starts the process, waits until the database makes it wait for us, and only then commits.
     *
     * @param  array<string>  $arguments
     */
    private function meet(Closure $first, array $arguments): void
    {
        $process = new Process([PHP_BINARY, __DIR__.'/report-process.php', ...$arguments], base_path(), [
            'APP_ENV' => 'testing', 'DB_DATABASE' => DB::connection()->getDatabaseName(), 'BROADCAST_CONNECTION' => 'null',
            'EXPO_PUSH_ENABLED' => 'false', 'QUEUE_CONNECTION' => 'sync', 'CACHE_STORE' => 'array',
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
        $this->assertStringEndsWith('done', trim($process->getOutput()));
    }

    public function test_a_deletion_waits_until_the_report_names_the_file(): void
    {
        $this->meet(fn () => Reporting::store($this->me, new ReportTarget('message', $this->photo->id), 'harassment', ''), ['delete', $this->photo->id]);
        $this->assertSame(0, Message::query()->count());
        $this->assertSame('chat/race.jpg', Report::query()->sole()->media_path);
    }

    public function test_a_report_that_comes_a_moment_too_late_names_no_file(): void
    {
        $this->meet(fn () => $this->photo->delete(), ['report', $this->me->id, $this->photo->id]);
        $this->assertSame(0, Report::query()->count());
    }

    /** They share no concert, so no lock on one keeps the two apart. */
    public function test_the_same_block_twice_at_once_is_one_block(): void
    {
        [$one, $other] = User::factory()->count(2)->create()->all();
        $this->meet(fn () => Blocking::block($one->id, $other->id), ['block', $one->id, $other->id]);
        $this->assertSame($other->id, Block::query()->where('blocker_id', $one->id)->sole()->blocked_id);
    }
}
