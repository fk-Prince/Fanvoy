<?php

declare(strict_types=1);

namespace Tests\Feature\Chat;

use App\Domain\Chat\Chat;
use App\Domain\Chat\Pins;
use App\Domain\Groups\GroupRules;
use App\Events\Changed;
use App\Models\Concert;
use App\Models\Group;
use App\Models\MeetingPoint;
use App\Models\Membership;
use App\Models\Message;
use App\Models\MessageReaction;
use App\Models\User;
use App\Support\ConcertLock;
use App\Support\Iso;
use App\Support\ServiceError;
use Closure;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

/** The cases of `chat-service.test.ts` and the chat part of `safety-rules.test.ts` in the app, and what only a server has to fear. */
class ChatTest extends TestCase
{
    private const array POINT = ['place' => 'North gate', 'at' => '2027-05-01T08:00:00.000Z', 'note' => 'By the clock', 'pin' => null];

    private const array PHOTO = ['media_kind' => 'photo', 'media_path' => 'chat/test.jpg', 'media_poster_path' => null, 'media_width' => 4, 'media_height' => 3, 'media_duration_ms' => null];

    private User $me;

    private User $ana;

    private User $ben;

    private User $eli;

    private Concert $concert;

    private Group $group;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-01-20T12:00:00Z');
        [$this->me, $this->ana, $this->ben, $this->eli] = User::factory()->count(4)->sequence(
            ['display_name' => 'Me'], ['display_name' => 'Ana'], ['display_name' => 'Ben'], ['display_name' => 'Eli'],
        )->create()->all();
        $this->concert = $this->concert();
        $this->group = Group::query()->create(['concert_id' => $this->concert->id, 'name' => 'Shared', 'organizer_id' => $this->ana->id, 'maximum_members' => 4, 'status' => 'open']);
        $this->membership($this->group, $this->ana, at: Carbon::parse('2026-01-01T12:00:00Z'));
        $this->membership($this->group, $this->ben, at: Carbon::parse('2026-01-02T12:00:00Z'));
        $this->membership($this->group, $this->me, at: Carbon::parse('2026-01-10T12:00:00Z'));
    }

    private function message(User $from, string $at, ?Group $group = null, ?string $id = null): Message
    {
        return Message::query()->create([
            'id' => $id ?? (string) Str::uuid(), 'group_id' => ($group ?? $this->group)->id, 'sender_id' => $from->id,
            'text' => 'Text', 'sent_at' => Carbon::parse($at),
        ]);
    }

    /** @return array<string> out of order on purpose; the third and fourth share a time */
    private function history(): array
    {
        $a = '00000000-0000-4000-8000-00000000000a';
        $b = '00000000-0000-4000-8000-00000000000b';
        $fourth = $this->message($this->me, '2026-01-13T12:00:00Z');
        $first = $this->message($this->ana, '2026-01-05T12:00:00Z');
        $this->message($this->ben, '2026-01-12T12:00:00Z', id: $b);
        $this->message($this->ana, '2026-01-12T12:00:00Z', id: $a);
        $second = $this->message($this->ben, '2026-01-11T12:00:00Z');

        return [$first->id, $second->id, $a, $b, $fourth->id];
    }

    private function path(string $rest = '', ?Group $group = null): string
    {
        return '/groups/'.($group ?? $this->group)->id.$rest;
    }

    /** @return array<string> */
    private function ids(User $as, string $query = ''): array
    {
        return array_column($this->api($as, 'GET', $this->path('/messages'.$query))->assertOk()->json(), 'id');
    }

    private function preview(User $as, ?Group $group = null): ?array
    {
        return collect($this->api($as, 'GET', '/chats')->assertOk()->json())->firstWhere('groupId', ($group ?? $this->group)->id);
    }

    private function send(User $as, mixed $text = 'Hello', mixed $id = null, ?Group $group = null): TestResponse
    {
        return $this->api($as, 'POST', $this->path('/messages', $group), ['clientId' => $id ?? (string) Str::uuid(), 'text' => $text]);
    }

    /** @return array<array{string, string, array<mixed>}> */
    private function calls(string $groupId): array
    {
        return [
            ['GET', "/groups/{$groupId}/messages", []],
            ['POST', "/groups/{$groupId}/messages", ['clientId' => (string) Str::uuid(), 'text' => 'Hi']],
            ['POST', "/groups/{$groupId}/read", []],
            ['GET', "/groups/{$groupId}/pinned", []],
            ['PUT', "/groups/{$groupId}/messages/".Str::uuid().'/reaction', ['emoji' => '👍']],
            ['PUT', "/groups/{$groupId}/messages/".Str::uuid().'/pin', ['pinned' => true]],
            ['PUT', "/groups/{$groupId}/meeting-point", self::POINT],
            ['DELETE', "/groups/{$groupId}/meeting-point", []],
        ];
    }

    private function assertAll(string $code, ?User $as, ?string $groupId = null): void
    {
        foreach ($this->calls($groupId ?? $this->group->id) as [$method, $path, $body]) {
            $this->assertCode($code, $this->api($as, $method, $path, $body));
        }
        $this->assertSame(0, Message::query()->where('text', 'Hi')->count());
        $this->assertSame(0, MeetingPoint::query()->count());
    }

    public function test_members_read_messages_by_time_and_then_by_id(): void
    {
        $expected = $this->history();
        $answer = $this->api($this->me, 'GET', $this->path('/messages'))->assertOk()->json();
        $this->assertSame($expected, array_column($answer, 'id'));
        $this->assertSame([
            'id' => $expected[0], 'groupId' => $this->group->id, 'senderId' => $this->ana->id, 'text' => 'Text', 'media' => null,
            'sentAt' => '2026-01-05T12:00:00.000Z', 'pinnedAt' => null, 'status' => 'sent',
            'createdAt' => '2026-01-20T12:00:00.000Z', 'updatedAt' => '2026-01-20T12:00:00.000Z',
            'sender' => ['id' => $this->ana->id, 'displayName' => 'Ana', 'photoUri' => null], 'isMine' => false, 'reactions' => [],
        ], $answer[0]);
        $this->assertTrue($answer[4]['isMine']);
    }

    public function test_guests_people_without_a_profile_and_suspended_people_are_refused(): void
    {
        $this->assertAll('not_signed_in', null);
        $this->assertCode('not_signed_in', $this->api(null, 'GET', '/chats'));
        $new = User::factory()->withoutProfile()->create();
        $this->assertAll('profile_required', $new);
        $this->assertCode('profile_required', $this->api($new, 'GET', '/chats'));
        $this->ben->update(['suspended_at' => now()]);
        $this->assertAll('account_suspended', $this->ben);
        $this->assertCode('account_suspended', $this->api($this->ben, 'GET', '/chats'));
    }

    public function test_someone_who_never_joined_gets_nothing(): void
    {
        $this->history();
        $this->assertAll('not_allowed', $this->eli);
        $this->assertSame([], $this->api($this->eli, 'GET', '/chats')->json());
    }

    public function test_unknown_and_malformed_groups_do_not_exist(): void
    {
        $this->assertAll('not_found', $this->me, (string) Str::uuid());
        $this->assertAll('not_found', $this->me, 'g-1');
    }

    public function test_a_stranger_in_a_block_with_a_member_cannot_tell_that_the_group_exists(): void
    {
        $block = $this->block($this->eli, $this->ben);
        $this->assertAll('not_found', $this->eli);
        $block->delete();
        $this->block($this->ben, $this->eli);
        $this->assertAll('not_found', $this->eli);
    }

    #[DataProvider('otherStatuses')]
    public function test_only_members_get_in(string $status): void
    {
        $this->history();
        Membership::query()->where('user_id', $this->me->id)->update(['status' => $status]);
        $this->assertAll('not_allowed', $this->me);
        $this->assertNull($this->preview($this->me));
    }

    /** @return array<array{string}> */
    public static function otherStatuses(): array
    {
        return [['removed'], ['requested'], ['waitlisted'], ['declined'], ['left']];
    }

    public function test_access_ends_with_the_membership(): void
    {
        $this->history();
        ConcertLock::run($this->concert->id, fn () => GroupRules::endMembership($this->group, $this->me->id, 'removed', now()));
        $this->assertAll('not_allowed', $this->me);
        $this->assertNull($this->preview($this->me));
        $this->assertCount(5, $this->ids($this->ana));
    }

    public function test_messages_come_in_pages_of_two_hundred(): void
    {
        $start = Carbon::parse('2026-01-11T00:00:00Z');
        $rows = array_map(fn (int $i): array => [
            'id' => (string) Str::uuid(), 'group_id' => $this->group->id, 'sender_id' => $this->ana->id, 'text' => "No. {$i}",
            // Every pair shares a time, so a page can end in the middle of one.
            'sent_at' => Iso::instant($start->copy()->addSeconds(intdiv($i + 1, 2))), 'created_at' => now(), 'updated_at' => now(),
        ], range(1, 250));
        Message::query()->insert($rows);
        $newest = $this->ids($this->me);
        $this->assertCount(200, $newest);
        $older = $this->ids($this->me, "?before={$newest[0]}");
        $this->assertCount(50, $older);
        $this->assertCount(250, array_unique([...$older, ...$newest]));
        $this->assertSame([], $this->ids($this->me, "?before={$older[0]}"));
    }

    public function test_paging_from_a_message_that_is_not_in_this_chat_is_refused(): void
    {
        $elsewhere = $this->message($this->eli, '2026-01-11T12:00:00Z', $this->group($this->concert(), $this->eli));
        foreach ([$elsewhere->id, (string) Str::uuid(), 'nonsense'] as $before) {
            $this->assertCode('invalid', $this->api($this->me, 'GET', $this->path("/messages?before={$before}")));
        }
        $this->assertCode('invalid', $this->api($this->me, 'GET', $this->path('/messages?before[]=x')));
    }

    public function test_messages_of_blocked_people_are_hidden_in_both_directions(): void
    {
        [$first, $second, $a, $b, $fourth] = $this->history();
        $this->block($this->me, $this->ben);
        $this->assertSame([$first, $a, $fourth], $this->ids($this->me));
        $this->assertSame([$first, $second, $a, $b], $this->ids($this->ben));
        $this->assertSame(1, $this->preview($this->me)['unreadCount']);
        $last = $this->message($this->ben, '2026-01-14T12:00:00Z');
        $this->assertSame($fourth, $this->preview($this->me)['lastMessage']['id']);
        $this->assertSame($last->id, $this->preview($this->ana)['lastMessage']['id']);
    }

    public function test_text_is_trimmed_and_stored_once_however_often_it_is_sent(): void
    {
        $id = (string) Str::uuid();
        $sent = $this->send($this->me, "  Hello\u{a0}", $id)->assertOk()->json();
        $this->assertSame([$id, 'Hello', 'sent', true, '2026-01-20T12:00:00.000Z'], [$sent['id'], $sent['text'], $sent['status'], $sent['isMine'], $sent['sentAt']]);
        $this->travel(5)->minutes();
        Event::fake([Changed::class]);
        $this->assertSame($sent, $this->send($this->me, 'Hello', $id)->json());
        $this->assertSame($sent, $this->send($this->me, 'Hello', strtoupper($id))->json());
        Event::assertNotDispatched(Changed::class);
        $this->assertSame([$id], $this->ids($this->ana));
    }

    /**
     * Sends as `me` and counts how often the photo is stored. `$meanwhile` happens while that is going on.
     *
     * @return array{array<string, mixed>|string, int} the message or the error code
     */
    private function sendPhoto(mixed $text = '', mixed $id = null, ?Closure $meanwhile = null, ?User $as = null): array
    {
        $stored = 0;
        try {
            $answer = Chat::send(($as ?? $this->me)->id, $this->group->id, $id ?? (string) Str::uuid(), $text, function () use (&$stored, $meanwhile): array {
                $stored++;
                Storage::disk('local')->put(self::PHOTO['media_path'], 'photo');
                $meanwhile === null || $meanwhile();

                return self::PHOTO;
            });
        } catch (ServiceError $error) {
            $answer = $error->errorCode;
        }

        return [$answer, $stored];
    }

    public function test_a_photo_needs_no_text_and_is_stored_once_however_often_it_is_sent(): void
    {
        Storage::fake('local');
        foreach (['', null, "  \n", ' Look '] as $text) {
            $id = (string) Str::uuid();
            [$sent, $stored] = $this->sendPhoto($text, $id);
            $this->assertSame([$id, trim((string) $text), 1], [$sent['id'], $sent['text'], $stored]);
            $this->assertSame(['photo', null, 4, 3, null], [$sent['media']['kind'], $sent['media']['posterUri'], $sent['media']['width'], $sent['media']['height'], $sent['media']['durationMs']]);
            $this->assertSame([$sent, 0], $this->sendPhoto($text, strtoupper($id)));
        }
        $this->assertSame('photo', $this->preview($this->ana)['lastMessage']['media']['kind']);
        $this->assertSame(4, $this->preview($this->ana)['unreadCount']);
        Storage::disk('local')->assertExists(self::PHOTO['media_path']);
        // It did arrive before the group closed; only the answer was lost.
        $this->group->update(['status' => 'closed']);
        $this->assertSame([$sent, 0], $this->sendPhoto(' Look ', $id));
    }

    public function test_a_photo_that_cannot_be_sent_is_not_even_stored(): void
    {
        Storage::fake('local');
        $theirs = $this->message($this->ana, '2026-01-11T12:00:00Z');
        foreach ([['Hi', $theirs->id], ['Hi', 'client-1'], ['Hi', ['x']], [str_repeat('a', 2001), null], [['a'], null], [5, null]] as [$text, $id]) {
            $this->assertSame(['invalid', 0], $this->sendPhoto($text, $id));
        }
        $this->assertSame(['not_allowed', 0], $this->sendPhoto(as: $this->eli));
        $this->group->update(['status' => 'closed']);
        $this->assertSame(['group_closed', 0], $this->sendPhoto());
        $this->group->update(['status' => 'open']);
        $this->concert->update(['status' => 'cancelled']);
        $this->assertSame(['concert_closed', 0], $this->sendPhoto());
        $this->assertSame(1, Message::query()->count());
    }

    public function test_the_file_goes_when_the_message_is_refused_after_all(): void
    {
        Storage::fake('local');
        $removed = fn () => Membership::query()->where('user_id', $this->me->id)->update(['status' => 'removed']);
        $this->assertSame(['group_closed', 1], $this->sendPhoto(meanwhile: fn () => $this->group->update(['status' => 'closed'])));
        Storage::disk('local')->assertMissing(self::PHOTO['media_path']);
        $this->group->update(['status' => 'open']);
        $this->assertSame(['invalid', 1], $this->sendPhoto(meanwhile: fn () => throw new ServiceError('invalid')));
        $this->assertSame(['not_allowed', 1], $this->sendPhoto(meanwhile: $removed));
        Storage::disk('local')->assertMissing(self::PHOTO['media_path']);
        $this->assertSame(0, Message::query()->count());
    }

    public function test_the_same_photo_arriving_twice_at_once_keeps_one_file(): void
    {
        Storage::fake('local');
        $id = (string) Str::uuid();
        [$sent, $stored] = $this->sendPhoto('Second', $id, fn () => $this->message($this->me, '2026-01-12T12:00:00Z', id: $id));
        $this->assertSame([$id, 'Text', null, 1], [$sent['id'], $sent['text'], $sent['media'], $stored]);
        Storage::disk('local')->assertMissing(self::PHOTO['media_path']);
    }

    public function test_the_time_of_a_message_is_the_servers(): void
    {
        $body = ['clientId' => (string) Str::uuid(), 'text' => 'Hi there', 'sentAt' => '2020-01-01T00:00:00.000Z', 'senderId' => $this->ana->id];
        $sent = $this->api($this->me, 'POST', $this->path('/messages'), $body)->assertOk()->json();
        $this->assertSame(['2026-01-20T12:00:00.000Z', $this->me->id], [$sent['sentAt'], $sent['senderId']]);
    }

    public function test_an_id_that_belongs_to_another_message_is_refused(): void
    {
        $theirs = $this->message($this->ana, '2026-01-11T12:00:00Z');
        $this->assertCode('invalid', $this->send($this->me, 'Mine now', $theirs->id));
        $mine = $this->message($this->me, '2026-01-11T12:00:00Z');
        $other = $this->group($this->concert(), $this->me);
        $this->assertCode('invalid', $this->send($this->me, 'Text', $mine->id, $other));
        $this->assertSame(2, Message::query()->count());
    }

    #[DataProvider('badMessages')]
    public function test_bad_messages_are_refused(mixed $id, mixed $text): void
    {
        $this->assertCode('invalid', $this->send($this->me, $text, $id));
        $this->assertSame(0, Message::query()->count());
    }

    /** @return array<string, array{mixed, mixed}> */
    public static function badMessages(): array
    {
        $id = '7d444840-9dc0-41d1-b245-5ffdce74fad2';

        return [
            'empty' => [$id, '   '], 'only control characters' => [$id, "\u{0}\u{7}\n"], 'too long' => [$id, str_repeat('a', 2001)],
            'too long in emoji' => [$id, str_repeat('🎸', 1001)], 'a list' => [$id, ['a']], 'a number' => [$id, 5], 'an id that is no uuid' => ['client-1', 'Hi'],
            'an id that is a list' => [[$id], 'Hi'],
        ];
    }

    public function test_text_is_counted_like_the_app_does_and_loses_control_characters(): void
    {
        $this->assertSame(str_repeat('🎸', 1000), $this->send($this->me, str_repeat('🎸', 1000))->assertOk()->json('text'));
        $this->assertSame(str_repeat('é', 2000), $this->send($this->me, str_repeat('é', 2000))->assertOk()->json('text'));
        $this->assertSame("One\nTwo 👩‍🚀 [31m", $this->send($this->me, "One\r\nT\u{0}wo 👩‍🚀 \u{1b}[31m\u{85}")->assertOk()->json('text'));
        $this->api($this->me, 'POST', $this->path('/messages'))->assertStatus(422);
    }

    public function test_a_closed_group_refuses_new_messages(): void
    {
        $mine = $this->message($this->me, '2026-01-11T12:00:00Z');
        $this->group->update(['status' => 'closed']);
        $this->assertCode('group_closed', $this->send($this->me));
        $this->assertCode('group_closed', $this->api($this->me, 'PUT', $this->path('/meeting-point'), self::POINT));
        $this->assertCode('group_closed', $this->api($this->me, 'DELETE', $this->path('/meeting-point')));
        $this->assertTrue($this->preview($this->me)['readOnly']);
        // It did arrive before the group closed; only the answer was lost.
        $this->send($this->me, 'Text', $mine->id)->assertOk();
    }

    public function test_a_cancelled_or_removed_concert_keeps_the_chat_readable_but_refuses_changes(): void
    {
        $this->history();
        $this->assertFalse($this->preview($this->me)['readOnly']);
        foreach ([['status' => 'cancelled'], ['status' => 'scheduled', 'removed_at' => now()]] as $change) {
            $this->concert->update($change);
            $this->assertCount(5, $this->ids($this->me));
            $this->assertTrue($this->preview($this->me)['readOnly']);
            $this->assertCode('concert_closed', $this->send($this->me));
            $this->assertCode('concert_closed', $this->api($this->me, 'PUT', $this->path('/meeting-point'), self::POINT));
        }
        $this->api($this->me, 'POST', $this->path('/read'))->assertNoContent();
    }

    public function test_the_list_is_sorted_by_latest_activity(): void
    {
        // Without messages the day of joining counts.
        $mine = Group::query()->create(['concert_id' => $this->concert(artist: 'Second Act')->id, 'name' => 'Mine', 'organizer_id' => $this->me->id, 'maximum_members' => 4, 'status' => 'forming']);
        $this->membership($mine, $this->me, at: Carbon::parse('2026-01-12T18:00:00Z'));
        $this->history();
        $list = $this->api($this->me, 'GET', '/chats')->json();
        $this->assertSame([$this->group->id, $mine->id], array_column($list, 'groupId'));
        $this->assertSame(['groupId' => $mine->id, 'groupName' => 'Mine', 'concertName' => 'Second Act', 'lastMessage' => null, 'unreadCount' => 0, 'readOnly' => false], $list[1]);
        $this->send($this->me, group: $mine)->assertOk();
        $this->assertSame([$mine->id, $this->group->id], array_column($this->api($this->me, 'GET', '/chats')->json(), 'groupId'));
    }

    public function test_the_list_needs_the_same_number_of_queries_for_many_chats(): void
    {
        $count = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            Chat::list($this->me->id);

            return count(DB::getQueryLog());
        };
        $this->history();
        $one = $count();
        for ($i = 0; $i < 5; $i++) {
            $this->message($this->ana, '2026-01-19T12:00:00Z', $this->group($this->concert(), $this->ana, [$this->me]));
        }
        $this->assertSame($one, $count());
        $this->assertLessThanOrEqual(9, $one);
    }

    public function test_reading_needs_the_same_number_of_queries_for_many_messages_and_reactions(): void
    {
        $count = function (string $what): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $what === 'pins' ? Pins::list($this->me->id, $this->group->id) : Chat::messages($this->me->id, $this->group->id, null);

            return count(DB::getQueryLog());
        };
        $add = function (int $messages): void {
            for ($i = 0; $i < $messages; $i++) {
                $message = $this->message($this->ana, '2026-01-15T12:00:00Z');
                $message->update(['pinned_at' => now(), 'media_kind' => 'photo', 'media_path' => "chat/{$message->id}.jpg", 'media_width' => 4, 'media_height' => 3]);
                foreach ([$this->ana, $this->ben, $this->me] as $person) {
                    MessageReaction::query()->create(['message_id' => $message->id, 'user_id' => $person->id, 'emoji' => '👍']);
                }
            }
        };
        $add(1);
        $one = [$count('messages'), $count('pins')];
        $add(8);
        $this->assertSame($one, [$count('messages'), $count('pins')]);
        $this->assertLessThanOrEqual(7, max($one));
    }

    public function test_unread_counts_other_peoples_messages_since_joining_or_the_last_visit(): void
    {
        $this->history();
        // The first message is older than the viewer's membership and the last one is their own.
        $this->assertSame(3, $this->preview($this->me)['unreadCount']);
        $this->api($this->me, 'POST', $this->path('/read'))->assertNoContent();
        $this->assertSame(0, $this->preview($this->me)['unreadCount']);
        $this->message($this->ana, '2026-01-14T12:00:00Z');
        $this->assertSame(1, $this->preview($this->me)['unreadCount']);
    }

    public function test_reading_and_unread_go_by_the_millisecond(): void
    {
        $this->message($this->ana, '2026-01-14T12:00:00.250Z');
        $this->api($this->me, 'POST', $this->path('/read'))->assertNoContent();
        $this->assertSame(0, $this->preview($this->me)['unreadCount']);
        $this->message($this->ana, '2026-01-14T12:00:00.251Z');
        $this->assertSame(1, $this->preview($this->me)['unreadCount']);
        $this->assertStringEndsWith('.251Z', $this->preview($this->me)['lastMessage']['sentAt']);
    }

    public function test_messages_sent_while_away_are_not_unread_after_joining_again(): void
    {
        $this->history();
        $this->api($this->me, 'POST', $this->path('/read'));
        $this->message($this->ana, '2026-01-15T12:00:00Z');
        $row = Membership::query()->where('user_id', $this->me->id)->sole();
        $row->moveTo('left', Carbon::parse('2026-01-14T12:00:00Z'));
        $row->moveTo('member', Carbon::parse('2026-01-16T12:00:00Z'));
        $row->save();
        $this->assertSame(0, $this->preview($this->me)['unreadCount']);
    }

    public function test_marking_as_read_again_changes_nothing_and_tells_nobody(): void
    {
        $this->history();
        Event::fake([Changed::class]);
        $this->api($this->me, 'POST', $this->path('/read'))->assertNoContent();
        Event::assertDispatchedTimes(Changed::class, 1);
        Event::assertDispatched(fn (Changed $e): bool => $e->userIds === [$this->me->id] && $e->topics === ['chat']);
        $before = Membership::query()->where('user_id', $this->me->id)->sole()->getAttributes();
        $this->travel(1)->hours();
        $this->api($this->me, 'POST', $this->path('/read'))->assertNoContent();
        Event::assertDispatchedTimes(Changed::class, 1);
        $this->assertSame($before, Membership::query()->where('user_id', $this->me->id)->sole()->getAttributes());
    }

    public function test_a_message_is_announced_to_current_members_but_not_across_a_block(): void
    {
        $this->block($this->ben, $this->me);
        Event::fake([Changed::class]);
        $this->send($this->me)->assertOk();
        Event::assertDispatchedTimes(Changed::class, 1);
        Event::assertDispatched(fn (Changed $e): bool => $e->topics === ['chat']
            && collect($e->userIds)->sort()->values()->all() === collect([$this->me->id, $this->ana->id])->sort()->values()->all());
    }

    public function test_any_member_sets_replaces_and_clears_the_one_meeting_point(): void
    {
        Event::fake([Changed::class]);
        $first = $this->api($this->me, 'PUT', $this->path('/meeting-point'), self::POINT)->assertOk()->json();
        $expected = [...self::POINT, 'groupId' => $this->group->id, 'setBy' => $this->me->id];
        $this->assertEquals($expected, array_intersect_key($first, $expected));
        $this->travel(1)->hours();
        $second = $this->api($this->ben, 'PUT', $this->path('/meeting-point'), [...self::POINT, 'place' => ' South gate '])->assertOk()->json();
        $this->assertSame([$first['id'], 'South gate', $this->ben->id, $first['createdAt'], '2026-01-20T13:00:00.000Z'],
            [$second['id'], $second['place'], $second['setBy'], $second['createdAt'], $second['updatedAt']]);
        $this->assertSame(1, MeetingPoint::query()->count());
        $this->api($this->ana, 'DELETE', $this->path('/meeting-point'))->assertNoContent();
        $this->assertSame(0, MeetingPoint::query()->count());
        Event::assertDispatchedTimes(Changed::class, 3);
        $this->api($this->ana, 'DELETE', $this->path('/meeting-point'))->assertNoContent();
        Event::assertDispatchedTimes(Changed::class, 3);
    }

    public function test_the_pin_is_kept_exactly_and_can_be_taken_off(): void
    {
        $pin = ['latitude' => 35.681236, 'longitude' => 139.767125];
        $this->assertSame($pin, $this->api($this->me, 'PUT', $this->path('/meeting-point'), [...self::POINT, 'pin' => $pin])->json('pin'));
        $this->assertSame($pin['longitude'], MeetingPoint::query()->sole()->longitude);
        $without = self::POINT;
        unset($without['pin']);
        $this->assertNull($this->api($this->ben, 'PUT', $this->path('/meeting-point'), $without)->assertOk()->json('pin'));
        $this->assertNull(MeetingPoint::query()->sole()->latitude);
    }

    /** @param  array<string, mixed>  $change */
    #[DataProvider('badPoints')]
    public function test_bad_meeting_points_are_refused(array $change): void
    {
        $this->assertCode('invalid', $this->api($this->me, 'PUT', $this->path('/meeting-point'), [...self::POINT, ...$change]));
        $this->assertSame(0, MeetingPoint::query()->count());
    }

    /** @return array<string, array{array<string, mixed>}> */
    public static function badPoints(): array
    {
        return [
            'no place' => [['place' => ' ']], 'long place' => [['place' => str_repeat('a', 121)]], 'long note' => [['note' => str_repeat('a', 201)]],
            'note is a list' => [['note' => ['a']]], 'no real time' => [['at' => 'tomorrow']], 'no such day' => [['at' => '2027-02-30T08:00:00Z']],
            'not in UTC' => [['at' => '2027-05-01T08:00:00+02:00']], 'year zero' => [['at' => '0000-01-01T00:00:00Z']], 'time is a number' => [['at' => 5]],
            'not on earth' => [['pin' => ['latitude' => 91, 'longitude' => 0]]], 'half a pin' => [['pin' => ['latitude' => 1]]],
            'pin as text' => [['pin' => ['latitude' => '1', 'longitude' => '1']]], 'pin is a word' => [['pin' => 'here']],
        ];
    }

    public function test_a_meeting_point_may_have_an_empty_note_and_a_short_time(): void
    {
        $body = [...self::POINT, 'note' => '', 'at' => '2027-05-01T08:00Z', 'place' => "Gate\u{0} 1"];
        $point = $this->api($this->me, 'PUT', $this->path('/meeting-point'), $body)->assertOk()->json();
        $this->assertSame(['', '2027-05-01T08:00:00.000Z', 'Gate 1'], [$point['note'], $point['at'], $point['place']]);
    }

    public function test_only_members_see_the_meeting_point(): void
    {
        $this->api($this->ana, 'PUT', $this->path('/meeting-point'), self::POINT)->assertOk();
        $this->assertSame('North gate', $this->api($this->me, 'GET', $this->path())->json('meetingPoint.place'));
        foreach (['removed', 'left', 'requested'] as $status) {
            Membership::query()->where('user_id', $this->me->id)->update(['status' => $status]);
            $this->assertStringNotContainsString('North gate', $this->api($this->me, 'GET', $this->path())->getContent());
        }
        $this->assertStringNotContainsString('North gate', $this->api($this->eli, 'GET', $this->path())->getContent());
    }

    public function test_a_database_error_is_reported_without_the_text(): void
    {
        DB::statement("ALTER TABLE messages ADD CONSTRAINT test_refuses CHECK (text <> 'My secret text')");
        DB::statement("ALTER TABLE meeting_points ADD CONSTRAINT test_refuses CHECK (place <> 'My secret place')");
        Exceptions::fake();
        $this->assertCode('unknown', $this->send($this->me, 'My secret text')->assertStatus(500));
        $this->assertCode('unknown', $this->api($this->me, 'PUT', $this->path('/meeting-point'), [...self::POINT, 'place' => 'My secret place']));
        Exceptions::assertReportedCount(2);
        Exceptions::assertReported(fn (RuntimeException $e): bool => ! str_contains((string) $e, 'secret') && $e->getPrevious() === null);
        Exceptions::assertNotReported(QueryException::class);
    }

    public function test_no_answer_carries_a_private_field_of_someone_else(): void
    {
        $this->history();
        $this->ana->update(['settings' => ['privacy' => ['showPhoto' => false]], 'photo_path' => 'photos/secret.jpg']);
        $text = $this->api($this->me, 'GET', '/chats')->getContent().$this->api($this->me, 'GET', $this->path('/messages'))->getContent();
        $this->assertDoesNotMatchRegularExpression('/birthDate|"age|gender|"budget"|originCity|email|photos/', $text);
    }

    public function test_sending_and_other_writes_have_their_own_limits(): void
    {
        // One token, because every call of api() makes a new one.
        $headers = ['Authorization' => 'Bearer '.$this->me->createToken('test')->plainTextToken];
        $post = fn (string $path, array $body = []) => $this->json('POST', '/api/v1'.$this->path($path), $body, $headers);
        for ($i = 0; $i < 40; $i++) {
            $post('/read')->assertNoContent();
        }
        $this->assertCode('too_many_attempts', $post('/read')->assertStatus(429));
        for ($i = 0; $i < 60; $i++) {
            $post('/messages', ['clientId' => (string) Str::uuid(), 'text' => 'Hi'])->assertOk();
        }
        $this->assertCode('too_many_attempts', $post('/messages', ['clientId' => (string) Str::uuid(), 'text' => 'Hi']));
        $this->send($this->ana)->assertOk();
    }
}
