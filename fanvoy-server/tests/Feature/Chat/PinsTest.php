<?php

declare(strict_types=1);

namespace Tests\Feature\Chat;

use App\Domain\Push\SendPush;
use App\Events\Changed;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Message;
use App\Models\User;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PinsTest extends TestCase
{
    private User $me;

    private User $ana;

    private User $ben;

    private User $eli;

    private Concert $concert;

    private Group $group;

    private Message $message;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-01-20T12:00:00Z');
        [$this->me, $this->ana, $this->ben, $this->eli] = User::factory()->count(4)->sequence(
            ['display_name' => 'Me'], ['display_name' => 'Ana'], ['display_name' => 'Ben'], ['display_name' => 'Eli'],
        )->create()->all();
        $this->concert = $this->concert();
        $this->group = $this->group($this->concert, $this->ana, [$this->me, $this->ben]);
        $this->message = $this->message($this->ana);
    }

    /** @param  array<string, mixed>  $fields */
    private function message(User $from, ?Group $group = null, array $fields = []): Message
    {
        return Message::query()->create(['group_id' => ($group ?? $this->group)->id, 'sender_id' => $from->id, 'text' => 'Text', 'sent_at' => now(), ...$fields]);
    }

    private function pin(?User $as, mixed $pinned = true, ?string $messageId = null, ?string $groupId = null): TestResponse
    {
        $path = '/groups/'.($groupId ?? $this->group->id).'/messages/'.($messageId ?? $this->message->id).'/pin';

        return $this->api($as, 'PUT', $path, ['pinned' => $pinned]);
    }

    /** @return array<string> */
    private function pinned(User $as): array
    {
        return array_column($this->api($as, 'GET', "/groups/{$this->group->id}/pinned")->assertOk()->json(), 'id');
    }

    public function test_any_member_pins_and_unpins_for_everyone_and_the_last_pin_comes_first(): void
    {
        $second = $this->message($this->me);
        $this->assertSame([], $this->pinned($this->me));
        $this->assertSame('2026-01-20T12:00:00.000Z', $this->pin($this->me, true, $second->id)->assertOk()->json('pinnedAt'));
        $this->travel(5)->milliseconds();
        $answer = $this->pin($this->ben)->assertOk()->json();
        $this->assertSame([$this->message->id, '2026-01-20T12:00:00.005Z', []], [$answer['id'], $answer['pinnedAt'], $answer['reactions']]);
        $this->assertSame([$this->message->id, $second->id], $this->pinned($this->ana));
        $this->assertSame($this->ben->id, $this->message->refresh()->pinned_by);
        // Not the one who pinned it.
        $this->assertNull($this->pin($this->ana, false)->assertOk()->json('pinnedAt'));
        $this->assertSame([$second->id], $this->pinned($this->ben));
        $this->assertNull($this->message->refresh()->pinned_by);
    }

    public function test_pins_are_the_same_messages_as_in_the_chat(): void
    {
        $this->api($this->ben, 'PUT', "/groups/{$this->group->id}/messages/{$this->message->id}/reaction", ['emoji' => '🎉'])->assertOk();
        $answer = $this->pin($this->me)->assertOk()->json();
        $this->assertSame('Ben', $answer['reactions'][0]['displayName']);
        $this->assertSame([$answer], $this->api($this->me, 'GET', "/groups/{$this->group->id}/pinned")->json());
        $this->assertSame([$answer], $this->api($this->me, 'GET', "/groups/{$this->group->id}/messages")->json());
        $this->assertStringNotContainsString('pinnedBy', (string) json_encode($answer));
    }

    public function test_pinning_or_unpinning_twice_changes_nothing_and_tells_nobody(): void
    {
        $first = $this->pin($this->me)->assertOk()->json();
        Event::fake([Changed::class]);
        $this->travel(1)->hours();
        $again = $this->pin($this->ana)->assertOk()->json();
        $this->assertSame(['2026-01-20T12:00:00.000Z', $first['updatedAt']], [$again['pinnedAt'], $again['updatedAt']]);
        $this->assertSame($this->me->id, $this->message->refresh()->pinned_by);
        Event::assertNotDispatched(Changed::class);
        $this->pin($this->ana, false)->assertOk();
        $this->pin($this->me, false)->assertOk();
        Event::assertDispatchedTimes(Changed::class, 1);
    }

    public function test_the_group_has_a_limit_that_counts_what_is_pinned_now(): void
    {
        config(['fanvoy.chat.maximum_pins' => 20]);
        $pins = array_map(fn (int $i): Message => $this->message($this->ben, fields: ['pinned_at' => now()->subMinutes($i)]), range(1, 19));
        $this->message($this->eli, $this->group($this->concert(), $this->eli), ['pinned_at' => now()]);
        $this->pin($this->me)->assertOk();
        $another = $this->message($this->me);
        $this->assertCode('too_many_pins', $this->pin($this->me, true, $another->id)->assertStatus(409));
        // One that is pinned already takes no place.
        $this->pin($this->me)->assertOk();
        $this->pin($this->me, false, $pins[0]->id)->assertOk();
        $this->pin($this->me, true, $another->id)->assertOk();
        $this->assertCount(20, $this->pinned($this->me));
    }

    #[DataProvider('badValues')]
    public function test_only_true_or_false_is_taken(mixed $value): void
    {
        $this->pin($this->me)->assertOk();
        $this->assertCode('invalid', $this->pin($this->me, $value));
        $this->assertNotNull($this->message->refresh()->pinned_at);
    }

    /** @return array<string, array{mixed}> */
    public static function badValues(): array
    {
        return ['null' => [null], 'a word' => ['true'], 'an empty word' => [''], 'a number' => [0], 'one' => [1], 'a list' => [[true]]];
    }

    public function test_guests_strangers_and_former_members_are_refused(): void
    {
        $list = fn (?User $as): TestResponse => $this->api($as, 'GET', "/groups/{$this->group->id}/pinned");
        foreach ([$this->pin(null), $list(null)] as $answer) {
            $this->assertCode('not_signed_in', $answer);
        }
        foreach ([$this->pin($this->eli), $list($this->eli)] as $answer) {
            $this->assertCode('not_allowed', $answer);
        }
        $this->pin($this->me)->assertOk();
        foreach (['removed', 'left', 'waitlisted'] as $status) {
            Membership::query()->where('user_id', $this->me->id)->update(['status' => $status]);
            $this->assertCode('not_allowed', $this->pin($this->me, false));
            $this->assertCode('not_allowed', $list($this->me));
        }
        $this->assertSame([$this->message->id], $this->pinned($this->ana));
        $this->block($this->ben, $this->eli);
        $this->assertCode('not_found', $this->pin($this->eli));
        $this->assertCode('not_found', $list($this->eli));
    }

    public function test_pinned_messages_of_blocked_people_do_not_exist_in_either_direction(): void
    {
        $this->pin($this->ben)->assertOk();
        $mine = $this->message($this->me, fields: ['pinned_at' => now()]);
        foreach ([[$this->me, $this->ana], [$this->ana, $this->me]] as [$blocker, $blocked]) {
            $block = $this->block($blocker, $blocked);
            $this->assertSame([$mine->id], $this->pinned($this->me));
            $this->assertSame([$this->message->id], $this->pinned($this->ana));
            $this->assertCode('not_found', $this->pin($this->me, false));
            $this->assertCode('not_found', $this->pin($this->ana, false, $mine->id));
            $block->delete();
        }
        $this->assertCount(2, $this->pinned($this->me));
    }

    public function test_messages_of_other_groups_and_malformed_ids_do_not_exist(): void
    {
        $elsewhere = $this->message($this->me, $this->group($this->concert(), $this->me));
        foreach ([$elsewhere->id, (string) Str::uuid(), 'm-1'] as $id) {
            $this->assertCode('not_found', $this->pin($this->me, true, $id));
        }
        foreach ([(string) Str::uuid(), 'g-1'] as $id) {
            $this->assertCode('not_found', $this->pin($this->me, groupId: $id));
            $this->assertCode('not_found', $this->api($this->me, 'GET', "/groups/{$id}/pinned"));
        }
        $this->assertNull($elsewhere->refresh()->pinned_at);
    }

    public function test_a_closed_group_or_concert_keeps_its_pins_but_takes_no_change(): void
    {
        $this->pin($this->me)->assertOk();
        $this->group->update(['status' => 'closed']);
        $this->assertCode('group_closed', $this->pin($this->me));
        $this->assertCode('group_closed', $this->pin($this->me, false));
        $this->group->update(['status' => 'open']);
        foreach ([['status' => 'cancelled'], ['status' => 'scheduled', 'removed_at' => now()]] as $change) {
            $this->concert->update($change);
            $this->assertCode('concert_closed', $this->pin($this->me, false));
        }
        $this->assertSame([$this->message->id], $this->pinned($this->me));
    }

    public function test_a_pin_is_nothing_unread_and_rings_no_phone(): void
    {
        config(['fanvoy.push.enabled' => true]);
        Bus::fake([SendPush::class]);
        $this->api($this->me, 'POST', "/groups/{$this->group->id}/read")->assertNoContent();
        $this->travel(1)->minutes();
        $this->pin($this->ben)->assertOk();
        $this->assertSame(0, $this->api($this->me, 'GET', '/chats')->json('0.unreadCount'));
        $this->assertSame([$this->message->id], array_column($this->api($this->me, 'GET', "/groups/{$this->group->id}/messages")->json(), 'id'));
        Bus::assertNotDispatched(SendPush::class);
    }

    public function test_only_those_who_can_see_the_message_are_told(): void
    {
        $cara = User::factory()->create();
        $this->membership($this->group, $cara);
        $this->block($cara, $this->ana);
        // The message changes for Ben too, whoever pinned it.
        $this->block($this->ben, $this->me);
        Event::fake([Changed::class]);
        $this->pin($this->me)->assertOk();
        Event::assertDispatchedTimes(Changed::class, 1);
        Event::assertDispatched(fn (Changed $e): bool => $e->topics === ['chat']
            && collect($e->userIds)->sort()->values()->all() === collect([$this->me->id, $this->ana->id, $this->ben->id])->sort()->values()->all());
    }
}
