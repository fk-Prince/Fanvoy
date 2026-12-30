<?php

declare(strict_types=1);

namespace Tests\Feature\Groups;

use App\Domain\Groups\GroupRules;
use App\Models\Membership;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Symfony\Component\Process\Process;
use Tests\TestCase;

/** Real processes with their own connections. Their rows must be committed, so this test cleans up by itself. */
class SameMomentTest extends TestCase
{
    /** @var array<string> no transaction around the test */
    protected array $connectionsToTransact = [];

    protected function tearDown(): void
    {
        $this->assertStringStartsWith('fanvoy_test', DB::connection()->getDatabaseName());
        DB::statement('TRUNCATE users, artists, venues, concerts CASCADE');
        parent::tearDown();
    }

    /**
     * Holds the concert until every process waits for it, so they really meet.
     *
     * @param  array<array{User, Membership}>  $answers  who accepts what
     * @return array<string> what each process printed, sorted
     */
    private function atOnce(string $concertId, array $answers): array
    {
        $processes = [];
        DB::beginTransaction();
        try {
            DB::table('concerts')->where('id', $concertId)->lockForUpdate()->first();
            foreach ($answers as [$organizer, $request]) {
                $process = new Process([PHP_BINARY, __DIR__.'/answer-request.php', $organizer->id, $request->group_id, $request->id], base_path(), [
                    'APP_ENV' => 'testing', 'DB_DATABASE' => DB::connection()->getDatabaseName(), 'BROADCAST_CONNECTION' => 'null',
                    'EXPO_PUSH_ENABLED' => 'false', 'QUEUE_CONNECTION' => 'sync', 'CACHE_STORE' => 'array',
                ], null, 15);
                $process->start();
                $processes[] = $process;
            }
            $until = microtime(true) + 12;
            do {
                usleep(50_000);
                // Otherwise the first answer is repeated for the whole transaction.
                DB::select('SELECT pg_stat_clear_snapshot()');
                $waiting = DB::scalar("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
            } while ($waiting < count($answers) && microtime(true) < $until);
        } finally {
            DB::commit();
        }
        $printed = array_map(function (Process $p): string {
            $p->wait();
            // PHP on this computer may print a warning about an extension first.
            preg_match('/\w+$/', trim($p->getOutput()), $last);

            return $last[0] ?? 'nothing: '.$p->getErrorOutput();
        }, $processes);
        $this->assertSame(count($answers), (int) $waiting, 'The processes never met: '.implode(', ', $printed));
        sort($printed);

        return $printed;
    }

    public function test_two_accepts_for_the_last_spot_let_one_person_in(): void
    {
        [$a, $b, $c, $d, $e, $x, $y] = User::factory()->count(7)->create()->all();
        $concert = $this->concert();
        $group = $this->group($concert, $a, [$b, $c, $d, $e]);
        $requests = array_map(fn (User $u): Membership => $this->membership($group, $u, 'requested'), [$x, $y]);
        $this->assertSame(['accepted', 'group_full'], $this->atOnce($concert->id, [[$a, $requests[0]], [$a, $requests[1]]]));
        $this->assertCount(6, GroupRules::membersOf($group->id));
        $this->assertSame('full', $group->refresh()->status);
    }

    public function test_one_person_accepted_by_two_groups_joins_one(): void
    {
        [$a, $b, $x] = User::factory()->count(3)->create()->all();
        $concert = $this->concert();
        $requests = array_map(fn (User $u): Membership => $this->membership($this->group($concert, $u), $x, 'requested'), [$a, $b]);
        // The first accept cancels the other request, so the second organizer finds none.
        $this->assertSame(['accepted', 'not_found'], $this->atOnce($concert->id, [[$a, $requests[0]], [$b, $requests[1]]]));
        $this->assertSame(['left', 'member'], Membership::query()->where('user_id', $x->id)->orderBy('status')->pluck('status')->all());
    }
}
