<?php

declare(strict_types=1);

namespace Tests\Feature\Chat;

use App\Domain\Push\SendPush;
use App\Events\Changed;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Message;
use App\Models\MessageReaction;
use App\Models\User;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

class ReactionsTest extends TestCase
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

    private function message(User $from, ?Group $group = null): Message
    {
        return Message::query()->create(['group_id' => ($group ?? $this->group)->id, 'sender_id' => $from->id, 'text' => 'Text', 'sent_at' => now()]);
    }

    private function react(?User $as, mixed $emoji, ?string $messageId = null, ?string $groupId = null): TestResponse
    {
        $path = '/groups/'.($groupId ?? $this->group->id).'/messages/'.($messageId ?? $this->message->id).'/reaction';

        return $this->api($as, 'PUT', $path, ['emoji' => $emoji]);
    }

    /** @return array<array<string, mixed>> as this person reads them in the chat */
    private function reactions(User $as): array
    {
        $messages = $this->api($as, 'GET', "/groups/{$this->group->id}/messages")->assertOk()->json();

        return collect($messages)->firstWhere('id', $this->message->id)['reactions'];
    }

    public function test_reactions_are_shown_oldest_first_with_names(): void
    {
        $this->react($this->ben, '😂')->assertOk();
        $this->travel(1)->seconds();
        $answer = $this->react($this->me, '❤️')->assertOk()->json();
        $expected = [
            ['userId' => $this->ben->id, 'displayName' => 'Ben', 'emoji' => '😂', 'isMine' => false],
            ['userId' => $this->me->id, 'displayName' => 'Me', 'emoji' => '❤️', 'isMine' => true],
        ];
        $this->assertSame($expected, $answer['reactions']);
        $this->assertSame([$this->message->id, false, 'Ana'], [$answer['id'], $answer['isMine'], $answer['sender']['displayName']]);
        $this->assertSame($expected, $this->reactions($this->me));
        $this->assertSame([true, false], array_column($this->reactions($this->ben), 'isMine'));
    }

    public function test_every_offered_emoji_can_be_used_and_replaces_the_one_before(): void
    {
        foreach (config('fanvoy.chat.reactions') as $emoji) {
            $this->assertSame([$emoji], array_column($this->react($this->me, $emoji)->assertOk()->json('reactions'), 'emoji'));
        }
        $this->assertSame(1, MessageReaction::query()->count());
    }

    public function test_changing_ones_mind_keeps_the_place_in_the_row(): void
    {
        $this->react($this->me, '👍')->assertOk();
        $this->travel(1)->seconds();
        $this->react($this->ben, '👍')->assertOk();
        $this->travel(1)->seconds();
        $this->assertSame(['🎉', '👍'], array_column($this->react($this->me, '🎉')->json('reactions'), 'emoji'));
    }

    public function test_people_may_react_to_their_own_message(): void
    {
        $this->assertTrue($this->react($this->ana, '👍')->assertOk()->json('reactions.0.isMine'));
    }

    public function test_repeating_a_reaction_or_taking_back_none_is_no_error_and_tells_nobody(): void
    {
        $first = $this->react($this->me, '👍')->assertOk()->json();
        Event::fake([Changed::class]);
        $this->travel(1)->minutes();
        $this->assertSame($first, $this->react($this->me, '👍')->assertOk()->json());
        $this->assertSame($first, $this->react($this->me, '👍', strtoupper($this->message->id))->assertOk()->json());
        Event::assertNotDispatched(Changed::class);
        $this->assertSame([], $this->react($this->me, null)->assertOk()->json('reactions'));
        Event::assertDispatchedTimes(Changed::class, 1);
        $this->assertSame([], $this->react($this->me, null)->assertOk()->json('reactions'));
        Event::assertDispatchedTimes(Changed::class, 1);
        $this->assertSame(0, MessageReaction::query()->count());
    }

    public function test_only_ones_own_reaction_is_taken_back(): void
    {
        $this->react($this->ben, '👍')->assertOk();
        $this->assertSame(['Ben'], array_column($this->react($this->me, null)->assertOk()->json('reactions'), 'displayName'));
    }

    #[DataProvider('badEmoji')]
    public function test_anything_else_than_an_offered_emoji_is_refused(mixed $emoji): void
    {
        $this->react($this->me, '👍')->assertOk();
        $this->assertCode('invalid', $this->react($this->me, $emoji));
        $this->assertSame('👍', MessageReaction::query()->sole()->emoji);
    }

    /** @return array<string, array{mixed}> */
    public static function badEmoji(): array
    {
        return ['another emoji' => ['🔥'], 'a heart without its color' => ['❤'], 'two' => ['👍👍'], 'a word' => ['like'], 'a number' => [0], 'yes' => [true],
            'no' => [false], 'a list' => [['👍']], 'an empty list' => [[]], 'a zero byte' => ["👍\0👍"]];
    }

    public function test_a_body_without_an_emoji_takes_nothing_back(): void
    {
        $this->react($this->me, '👍')->assertOk();
        $path = "/groups/{$this->group->id}/messages/{$this->message->id}/reaction";
        $this->assertCode('invalid', $this->api($this->me, 'PUT', $path));
        $this->assertCode('invalid', $this->api($this->me, 'PUT', $path, ['reaction' => null]));
        $this->assertSame(1, MessageReaction::query()->count());
    }

    public function test_guests_strangers_and_former_members_are_refused(): void
    {
        $this->assertCode('not_signed_in', $this->react(null, '👍'));
        $this->assertCode('not_allowed', $this->react($this->eli, '👍'));
        $this->react($this->me, '👍')->assertOk();
        foreach (['removed', 'left', 'requested'] as $status) {
            Membership::query()->where('user_id', $this->me->id)->update(['status' => $status]);
            $this->assertCode('not_allowed', $this->react($this->me, null));
        }
        // It stays, like the messages of someone who left.
        $this->assertSame(['Me'], array_column($this->reactions($this->ana), 'displayName'));
    }

    public function test_a_stranger_in_a_block_with_a_member_cannot_tell_that_the_group_exists(): void
    {
        $this->block($this->eli, $this->ben);
        $this->assertCode('not_found', $this->react($this->eli, '👍'));
    }

    public function test_a_message_of_a_blocked_person_does_not_exist_in_either_direction(): void
    {
        foreach ([[$this->me, $this->ana], [$this->ana, $this->me]] as [$blocker, $blocked]) {
            $block = $this->block($blocker, $blocked);
            $this->assertCode('not_found', $this->react($this->me, '👍'));
            $this->assertCode('not_found', $this->react($this->me, 'nonsense'));
            $block->delete();
        }
        $this->assertSame(0, MessageReaction::query()->count());
    }

    public function test_reactions_of_blocked_people_are_hidden_in_both_directions(): void
    {
        $this->react($this->me, '👍')->assertOk();
        $this->travel(1)->seconds();
        $this->react($this->ben, '😮')->assertOk();
        $this->block($this->me, $this->ben);
        $this->assertSame(['Me'], array_column($this->reactions($this->me), 'displayName'));
        $this->assertSame(['Ben'], array_column($this->reactions($this->ben), 'displayName'));
        $this->assertSame(['Me', 'Ben'], array_column($this->reactions($this->ana), 'displayName'));
        $this->assertSame(['Me'], array_column($this->react($this->me, '🎉')->json('reactions'), 'displayName'));
    }

    public function test_a_suspended_person_reacts_without_a_name(): void
    {
        $this->react($this->ben, '👍')->assertOk();
        $this->ben->update(['suspended_at' => now()]);
        $this->assertSame([['userId' => $this->ben->id, 'displayName' => __('groups.withheld_member'), 'emoji' => '👍', 'isMine' => false]], $this->reactions($this->me));
        $this->assertCode('account_suspended', $this->react($this->ben, null));
    }

    public function test_messages_of_other_groups_and_malformed_ids_do_not_exist(): void
    {
        $elsewhere = $this->message($this->me, $this->group($this->concert(), $this->me));
        foreach ([$elsewhere->id, (string) Str::uuid(), 'm-1', '0'] as $id) {
            $this->assertCode('not_found', $this->react($this->me, '👍', $id));
        }
        foreach ([(string) Str::uuid(), 'g-1'] as $id) {
            $this->assertCode('not_found', $this->react($this->me, '👍', groupId: $id));
        }
        $this->assertSame(0, MessageReaction::query()->count());
    }

    public function test_a_closed_group_or_concert_keeps_its_reactions_but_takes_no_change(): void
    {
        $this->react($this->me, '👍')->assertOk();
        $this->group->update(['status' => 'closed']);
        foreach (['👍', '😂', null] as $emoji) {
            $this->assertCode('group_closed', $this->react($this->me, $emoji));
        }
        $this->group->update(['status' => 'open']);
        foreach ([['status' => 'cancelled'], ['status' => 'scheduled', 'removed_at' => now()]] as $change) {
            $this->concert->update($change);
            $this->assertCode('concert_closed', $this->react($this->me, null));
        }
        $this->assertSame(['👍'], array_column($this->reactions($this->me), 'emoji'));
    }

    public function test_a_reaction_is_nothing_unread_and_rings_no_phone(): void
    {
        config(['fanvoy.push.enabled' => true]);
        Bus::fake([SendPush::class]);
        $this->api($this->me, 'POST', "/groups/{$this->group->id}/read")->assertNoContent();
        $before = $this->api($this->me, 'GET', '/chats')->json();
        $this->travel(1)->minutes();
        $this->react($this->ben, '👍')->assertOk();
        $this->assertSame($before, $this->api($this->me, 'GET', '/chats')->json());
        $this->assertSame([0, []], [$before[0]['unreadCount'], $before[0]['lastMessage']['reactions']]);
        Bus::assertNotDispatched(SendPush::class);
    }

    public function test_only_those_who_can_see_a_reaction_are_told(): void
    {
        [$cara, $dan] = User::factory()->count(2)->create()->all();
        $this->membership($this->group, $cara);
        $this->membership($this->group, $dan);
        $this->membership($this->group, $this->eli, 'left');
        $this->block($cara, $this->me);
        $this->block($this->ana, $dan);
        Event::fake([Changed::class]);
        $this->react($this->me, '👍')->assertOk();
        Event::assertDispatchedTimes(Changed::class, 1);
        Event::assertDispatched(fn (Changed $e): bool => $e->topics === ['chat']
            && collect($e->userIds)->sort()->values()->all() === collect([$this->me->id, $this->ana->id, $this->ben->id])->sort()->values()->all());
    }

    public function test_a_database_error_is_reported_without_the_reaction(): void
    {
        DB::statement("ALTER TABLE message_reactions ADD CONSTRAINT test_refuses CHECK (emoji <> '😢')");
        Exceptions::fake();
        $this->assertCode('unknown', $this->react($this->me, '😢')->assertStatus(500));
        Exceptions::assertReportedCount(1);
        Exceptions::assertReported(fn (RuntimeException $e): bool => ! str_contains((string) $e, '😢') && $e->getPrevious() === null);
    }

    public function test_no_answer_carries_more_about_the_people_than_their_name(): void
    {
        $this->ben->update(['photo_path' => 'photos/secret.jpg', 'settings' => ['privacy' => ['showPhoto' => false]]]);
        $text = $this->react($this->ben, '👍')->getContent();
        $this->assertDoesNotMatchRegularExpression('/email|birth|photos\/|pinnedBy|createdBy/', $text);
        $this->assertSame(['userId', 'displayName', 'emoji', 'isMine'], array_keys($this->reactions($this->me)[0]));
    }
}
