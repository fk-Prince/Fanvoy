<?php

declare(strict_types=1);

namespace Tests\Feature\Live;

use App\Events\Changed;
use App\Models\Message;
use App\Models\User;
use App\Support\Changes;
use Illuminate\Broadcasting\BroadcastEvent;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

class ChangesTest extends TestCase
{
    /** Nothing listens on port 9, so every broadcast fails. */
    private function liveServerIsDown(): void
    {
        config(['broadcasting.default' => 'reverb', 'broadcasting.connections.reverb' => [
            ...config('broadcasting.connections.reverb'), 'key' => 'k', 'secret' => 's', 'app_id' => 'a',
            'options' => ['host' => '127.0.0.1', 'port' => 9, 'scheme' => 'http', 'useTLS' => false, 'timeout' => 1],
        ]]);
    }

    public function test_people_are_told_once_after_the_commit_and_never_after_a_rollback(): void
    {
        Event::fake([Changed::class]);
        DB::transaction(function (): void {
            Changes::notify(['a', 'b', 'a'], ['chat']);
            Event::assertNotDispatched(Changed::class);
        });
        Event::assertDispatchedTimes(Changed::class, 1);
        Event::assertDispatched(fn (Changed $e): bool => $e->userIds === ['a', 'b'] && $e->broadcastWith() === ['topics' => ['chat']]);
        DB::beginTransaction();
        Changes::notify(['a'], ['chat']);
        DB::rollBack();
        Changes::notify([], ['chat']);
        Event::assertDispatchedTimes(Changed::class, 1);
    }

    public function test_a_few_people_are_told_right_away_and_many_by_the_queue(): void
    {
        Queue::fake();
        Changes::notify(array_map(strval(...), range(1, 300)), ['concerts']);
        Queue::assertNothingPushed();
        Changes::notify(array_map(strval(...), range(1, 301)), ['concerts']);
        Queue::assertPushed(BroadcastEvent::class, 4);
    }

    public function test_a_live_server_that_is_down_does_not_fail_or_hold_up_a_request(): void
    {
        $this->liveServerIsDown();
        Exceptions::fake();
        [$ana, $me] = User::factory()->count(2)->create()->all();
        $group = $this->group($this->concert(), $ana, [$me]);
        $send = fn () => $this->api($me, 'POST', "/groups/{$group->id}/messages", ['clientId' => (string) Str::uuid(), 'text' => 'Hello']);
        $start = microtime(true);
        $send()->assertOk();
        $this->assertLessThan(2.5, microtime(true) - $start);
        $send()->assertOk();
        $this->assertSame(2, Message::query()->count());
        // The second request did not try again.
        Exceptions::assertReportedCount(1);
        $this->travel(11)->seconds();
        $send()->assertOk();
        Exceptions::assertReportedCount(2);
    }

    public function test_only_a_well_formed_request_for_your_own_channel_reaches_the_broadcaster(): void
    {
        config(['broadcasting.default' => 'reverb', 'broadcasting.connections.reverb.key' => 'k', 'broadcasting.connections.reverb.secret' => 's', 'broadcasting.connections.reverb.app_id' => 'a']);
        require base_path('routes/channels.php');
        Exceptions::fake();
        [$me, $other] = User::factory()->count(2)->create()->all();
        $ask = fn (mixed $channel, mixed $socket = '1.1') => $this->api($me, 'POST', '/broadcasting/auth', ['channel_name' => $channel, 'socket_id' => $socket]);
        foreach (['1', '1.1:x', "1.1\n2", 'a.b', '', null, 1.1, ['1.1']] as $socket) {
            $this->assertCode('invalid', $ask("private-user.{$me->id}", $socket)->assertStatus(422));
        }
        foreach ([null, ["private-user.{$me->id}"], 5] as $channel) {
            $this->assertCode('invalid', $ask($channel));
        }
        $others = ["private-user.{$other->id}", "private-encrypted-user.{$me->id}", "presence-user.{$me->id}", "user.{$me->id}",
            'private-user.'.strtoupper($me->id), "private-user.{$me->id}.x", 'private-foo'];
        foreach ($others as $channel) {
            $this->assertCode('not_allowed', $ask($channel)->assertStatus(403));
        }
        Exceptions::assertNothingReported();
        $ask("private-user.{$me->id}")->assertOk()->assertJsonStructure(['auth']);
    }

    /** An open socket outlives all three, which is harmless: it only says "ask again", and then the API refuses. */
    public function test_an_open_socket_is_of_no_use_after_signing_out_a_suspension_or_deleting_the_account(): void
    {
        config(['broadcasting.default' => 'reverb', 'broadcasting.connections.reverb.key' => 'k', 'broadcasting.connections.reverb.secret' => 's', 'broadcasting.connections.reverb.app_id' => 'a']);
        require base_path('routes/channels.php');
        $refused = function (User $user, string $token): string {
            $this->app['auth']->forgetGuards();
            $headers = ['Authorization' => "Bearer {$token}"];
            $listen = $this->json('POST', '/api/v1/broadcasting/auth', ['socket_id' => '1.1', 'channel_name' => "private-user.{$user->id}"], $headers)->json('error.code');
            $this->app['auth']->forgetGuards();
            $this->assertSame($listen, $this->json('GET', '/api/v1/chats', [], $headers)->json('error.code'));

            return (string) $listen;
        };
        [$out, $suspended, $deleted] = User::factory()->count(3)->create()->all();
        $tokens = array_map(fn (User $u): string => $u->createToken('phone')->plainTextToken, [$out, $suspended, $deleted]);
        $out->tokens()->delete();
        $suspended->update(['suspended_at' => now()]);
        $deleted->tokens()->delete();
        $deleted->delete();
        $this->assertSame('not_signed_in', $refused($out, $tokens[0]));
        $this->assertSame('account_suspended', $refused($suspended, $tokens[1]));
        $this->assertSame('not_signed_in', $refused($deleted, $tokens[2]));
        $this->assertSame(['topics' => ['chat']], (new Changed([$out->id], ['chat']))->broadcastWith());
    }
}
