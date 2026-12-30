<?php

declare(strict_types=1);

namespace Tests\Feature\Chat;

use App\Domain\Chat\Chat;
use App\Domain\Chat\Pins;
use App\Domain\Chat\Reactions;
use App\Domain\Groups\GroupRules;
use App\Models\Group;
use App\Models\Message;
use App\Models\MessageReaction;
use App\Models\User;
use App\Support\ConcertLock;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;
use Tests\TestCase;

/** Two real processes meet inside a transaction. Their rows must be committed, so this test cleans up by itself. */
class RaceTest extends TestCase
{
    /** @var array<string> no transaction around the test */
    protected array $connectionsToTransact = [];

    private User $me;

    private Group $group;

    protected function setUp(): void
    {
        parent::setUp();
        [$ana, $this->me] = User::factory()->count(2)->create()->all();
        $this->group = $this->group($this->concert(), $ana, [$this->me]);
    }

    protected function tearDown(): void
    {
        $this->assertStringStartsWith('fanvoy_test', DB::connection()->getDatabaseName());
        DB::statement('TRUNCATE users, artists, venues, concerts CASCADE');
        parent::tearDown();
    }

    /**
     * Does `$first` here, starts the process, waits until the database makes it wait for us, and only then commits.
     *
     * @param  array<string>  $arguments
     */
    private function meet(Closure $first, array $arguments): string
    {
        $process = new Process([PHP_BINARY, __DIR__.'/chat-process.php', ...$arguments], base_path(), [
            'APP_ENV' => 'testing', 'DB_DATABASE' => DB::connection()->getDatabaseName(), 'BROADCAST_CONNECTION' => 'null',
            'EXPO_PUSH_ENABLED' => 'false', 'QUEUE_CONNECTION' => 'sync', 'CACHE_STORE' => 'array',
        ], null, 20);
        DB::beginTransaction();
        try {
            $first();
            $process->start();
            $until = microtime(true) + 15;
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
        // PHP on this computer may print a warning about an extension first.
        preg_match('/\w+$/', trim($process->getOutput()), $last);

        return $last[0] ?? 'nothing';
    }

    public function test_someone_removed_at_the_same_moment_gets_no_message_in(): void
    {
        $remove = fn () => ConcertLock::run($this->group->concert_id, fn () => GroupRules::endMembership($this->group, $this->me->id, 'removed', now()));
        $this->assertSame('not_allowed', $this->meet($remove, ['send', $this->me->id, $this->group->id, (string) Str::uuid()]));
        $this->assertSame(0, Message::query()->count());
    }

    public function test_a_removal_waits_for_a_message_that_is_being_stored(): void
    {
        $send = fn () => Chat::send($this->me->id, $this->group->id, (string) Str::uuid(), 'Just in time');
        $this->assertSame('done', $this->meet($send, ['remove', $this->me->id, $this->group->id]));
        $this->assertSame(1, Message::query()->count());
        $this->assertFalse(GroupRules::membersOf($this->group->id)->contains('user_id', $this->me->id));
    }

    public function test_a_message_that_arrives_twice_at_once_is_stored_once(): void
    {
        $id = (string) Str::uuid();
        $send = fn () => Chat::send($this->me->id, $this->group->id, $id, 'First');
        $this->assertSame('done', $this->meet($send, ['send', $this->me->id, $this->group->id, $id]));
        $this->assertSame('First', Message::query()->sole()->text);
    }

    public function test_two_people_using_one_id_at_once_do_not_share_the_message(): void
    {
        $id = (string) Str::uuid();
        $send = fn () => Chat::send($this->group->organizer_id, $this->group->id, $id, 'First');
        $this->assertSame('invalid', $this->meet($send, ['send', $this->me->id, $this->group->id, $id]));
        $this->assertSame($this->group->organizer_id, Message::query()->sole()->sender_id);
    }

    private function message(bool $pinned = false): Message
    {
        return Message::query()->create([
            'group_id' => $this->group->id, 'sender_id' => $this->me->id, 'text' => 'Text', 'sent_at' => now(), 'pinned_at' => $pinned ? now() : null,
        ]);
    }

    public function test_two_people_cannot_both_take_the_last_place_for_a_pin(): void
    {
        for ($i = 1; $i < config('fanvoy.chat.maximum_pins'); $i++) {
            $this->message(pinned: true);
        }
        [$mine, $theirs] = [$this->message(), $this->message()];
        $pin = fn () => Pins::set($this->group->organizer_id, $this->group->id, $theirs->id, true);
        $this->assertSame('too_many_pins', $this->meet($pin, ['pin', $this->me->id, $this->group->id, $mine->id]));
        $this->assertSame(config('fanvoy.chat.maximum_pins'), Message::query()->whereNotNull('pinned_at')->count());
        $this->assertNull($mine->refresh()->pinned_at);
    }

    public function test_one_person_reacting_twice_at_once_has_one_reaction(): void
    {
        $message = $this->message();
        $react = fn () => Reactions::set($this->me->id, $this->group->id, $message->id, '👍');
        $this->assertSame('done', $this->meet($react, ['react', $this->me->id, $this->group->id, $message->id]));
        $this->assertSame('😂', MessageReaction::query()->sole()->emoji);
    }
}
