<?php

declare(strict_types=1);

namespace Tests\Feature\Groups;

use App\Domain\Groups\GroupRules;
use App\Domain\Safety\Reporting;
use App\Events\Changed;
use App\Models\Concert;
use App\Models\Group;
use App\Models\MeetingPoint;
use App\Models\Membership;
use App\Models\Message;
use App\Models\User;
use App\Support\DailyLimit;
use App\Support\Iso;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** What keeps one account from bothering many people, and one row from growing without end. */
class LimitsTest extends TestCase
{
    private User $me;

    private User $organizer;

    private Concert $show;

    private Group $group;

    protected function setUp(): void
    {
        parent::setUp();
        [$this->me, $this->organizer] = User::factory()->count(2)->create()->all();
        $this->show = $this->concert(['starts_at' => now()->addDays(90), 'ends_at' => now()->addDays(91)]);
        $this->plan($this->me, $this->show);
        $this->group = $this->group($this->show, $this->organizer);
    }

    private function ask(?Group $group = null): TestResponse
    {
        return $this->api($this->me, 'POST', '/groups/'.($group ?? $this->group)->id.'/request', ['note' => 'Hello']);
    }

    private function cancel(?Group $group = null): void
    {
        $this->api($this->me, 'DELETE', '/groups/'.($group ?? $this->group)->id.'/request')->assertOk();
    }

    private function row(): Membership
    {
        return GroupRules::rowOf($this->group->id, $this->me->id);
    }

    private function answer(bool $accept): void
    {
        $this->api($this->organizer, 'POST', "/groups/{$this->group->id}/requests/{$this->row()->id}", ['accept' => $accept])->assertOk();
    }

    private function assertMustWait(TestResponse $response, int $seconds): void
    {
        $response->assertStatus(429)->assertJsonPath('error.code', 'too_many_attempts');
        $this->assertEqualsWithDelta($seconds, $response->json('error.retryAfter'), 60);
    }

    public function test_after_a_no_someone_waits_a_week_and_after_the_second_it_is_final(): void
    {
        $this->ask()->assertOk();
        $this->answer(false);
        $this->assertMustWait($this->ask(), 7 * 86_400);
        $this->travel(6)->days();
        $this->assertMustWait($this->ask(), 86_400);
        $this->assertSame('declined', $this->row()->status);
        $this->travel(25)->hours();
        $this->ask()->assertOk();
        $this->answer(false);
        $this->travel(60)->days();
        $this->assertCode('removed_before', $this->ask());
        // Another group is not affected.
        $this->ask($this->group($this->show, User::factory()->create()))->assertOk();
    }

    public function test_cancelling_gives_no_request_back(): void
    {
        foreach (range(1, 3) as $ignored) {
            $this->ask()->assertOk();
            $this->cancel();
        }
        $this->assertCode('removed_before', $this->ask());
        $this->travel(30)->days();
        $this->assertCode('removed_before', $this->ask());
    }

    public function test_cancelling_does_not_shorten_the_wait_after_a_no(): void
    {
        $this->ask()->assertOk();
        $this->answer(false);
        $this->travel(8)->days();
        $this->ask()->assertOk();
        $this->cancel();
        $this->ask()->assertOk();
        $this->answer(false);
        $this->travel(8)->days();
        $this->assertCode('removed_before', $this->ask());
    }

    public function test_ten_requests_a_day_over_all_concerts(): void
    {
        $groups = array_map(function (): Group {
            $concert = $this->concert();
            $this->plan($this->me, $concert);

            return $this->group($concert, User::factory()->create());
        }, range(1, 11));
        foreach (array_slice($groups, 0, 10) as $group) {
            $this->ask($group)->assertOk();
            $this->cancel($group);
        }
        $this->assertMustWait($this->ask($groups[10]), 86_400);
        $this->assertNull(GroupRules::rowOf($groups[10]->id, $this->me->id));
        $this->travel(25)->hours();
        $this->ask($groups[10])->assertOk();
        $this->assertSame(1, DB::table('daily_actions')->count());
        $this->travel(25)->hours();
        DailyLimit::erase();
        $this->assertSame(0, DB::table('daily_actions')->count());
    }

    public function test_a_refused_request_does_not_count(): void
    {
        config(['fanvoy.groups.maximum_requests_per_day' => 1]);
        $full = $this->group($this->show, User::factory()->create(), [User::factory()->create()], ['maximum_members' => 2]);
        $this->assertCode('group_full', $this->ask($full));
        $this->ask()->assertOk();
    }

    public function test_five_new_groups_a_day_even_when_they_are_left_again(): void
    {
        $create = function (): TestResponse {
            $concert = $this->concert();
            $this->plan($this->me, $concert);

            return $this->api($this->me, 'POST', "/concerts/{$concert->id}/groups", ['name' => 'Ours', 'maximumMembers' => 4]);
        };
        foreach (range(1, 5) as $ignored) {
            $this->api($this->me, 'POST', "/groups/{$create()->assertOk()->json('id')}/leave")->assertNoContent();
        }
        $this->assertMustWait($create(), 86_400);
        $this->assertSame(5, Group::query()->where('organizer_id', $this->me->id)->count());
        $this->travel(25)->hours();
        $create()->assertOk();
    }

    public function test_names_that_lead_elsewhere_are_refused(): void
    {
        foreach (['www.scam.example', 'Ask @scam'] as $name) {
            $this->assertCode('invalid', $this->api($this->me, 'POST', "/concerts/{$this->show->id}/groups", ['name' => $name, 'maximumMembers' => 4]));
            $this->assertCode('invalid', $this->api($this->organizer, 'PUT', "/groups/{$this->group->id}", ['name' => $name, 'maximumMembers' => 4]));
        }
        $this->assertSame('Front row friends', $this->group->refresh()->name);
    }

    public function test_requests_that_a_block_hides_do_not_use_up_places(): void
    {
        foreach (range(1, 3) as $ignored) {
            $member = User::factory()->create();
            $group = $this->group($this->show, User::factory()->create(), [$member]);
            $this->ask($group)->assertOk();
            $this->api($member, 'PUT', "/blocks/{$this->me->id}")->assertNoContent();
        }
        $this->assertSame([], $this->api($this->me, 'GET', '/trips')->json('0.openRequests'));
        $this->ask()->assertOk();
    }

    public function test_the_history_stays_short_and_keeps_what_rules_look_for(): void
    {
        $row = $this->membership($this->group, User::factory()->create(), 'removed', now()->subDays(200));
        foreach (range(1, 60) as $i) {
            $row->moveTo($i === 5 ? 'member' : ($i % 2 ? 'left' : 'requested'), now()->subDays(100)->addDays($i));
        }
        $row->save();
        $history = $row->refresh()->history;
        // The newest 20, the removal, and the time as a member with its end.
        $this->assertCount(23, $history);
        $this->assertSame(['removed', 'member', 'requested'], array_column(array_slice($history, 0, 3), 'status'));
        $this->assertTrue(GroupRules::wasRemoved($row));
        $this->assertSame(30, $row->times_requested);
        $times = array_column($history, 'at');
        sort($times);
        $this->assertSame($times, array_column($history, 'at'));

        $sent = fn (int $day): Message => Message::query()->create([
            'id' => (string) Str::uuid(), 'group_id' => $this->group->id, 'sender_id' => $this->organizer->id, 'text' => 'x', 'sent_at' => now()->subDays(100)->addDays($day)->addHour(),
        ]);
        $this->assertTrue(Reporting::couldRead($sent(5), $row->user_id));
        $this->assertFalse(Reporting::couldRead($sent(7), $row->user_id));
    }

    public function test_the_migration_counts_and_shortens_what_is_there(): void
    {
        $entry = fn (string $status, int $day): array => ['status' => $status, 'at' => Iso::instant(now()->startOfDay()->subDays(400)->addDays($day))];
        $row = $this->membership($this->group, $this->me, 'left');
        $long = [$entry('removed', 0), $entry('declined', 1), $entry('member', 2), $entry('left', 3)];
        foreach (range(4, 303) as $day) {
            $long[] = $entry($day % 2 ? 'left' : 'requested', $day);
        }
        $row->update(['history' => $long]);
        $migration = require database_path('migrations/2026_12_31_000001_limit_requests_and_groups.php');
        $migration->down();
        $migration->up();
        $row = Membership::query()->findOrFail($row->id);
        $this->assertSame([150, 1, $long[1]['at']], [$row->times_requested, $row->times_declined, Iso::instant($row->declined_at)]);
        $this->assertEquals([$long[0], $long[2], $long[3], ...array_slice($long, -20)], $row->history);
    }

    public function test_the_organizer_sees_the_fifty_who_waited_longest_and_nobody_else_loads_any(): void
    {
        $people = User::factory()->count(53)->create()->all();
        foreach ($people as $i => $person) {
            $this->travelTo(now()->addMinute());
            $this->membership($this->group, $person, 'requested');
        }
        $people[0]->update(['suspended_at' => now()]);
        $this->block($this->organizer, $people[1]);
        $view = fn (User $as): array => $this->api($as, 'GET', "/groups/{$this->group->id}")->assertOk()->json('requests');
        $this->assertSame(array_map(fn (User $u): string => $u->id, array_slice($people, 2, 50)), array_column(array_column($view($this->organizer), 'user'), 'id'));

        $loaded = 0;
        Membership::retrieved(function () use (&$loaded): void {
            $loaded++;
        });
        $this->assertSame([], $view($this->me));
        $this->assertLessThan(5, $loaded);
    }

    public function test_a_meeting_point_goes_with_someone_who_is_removed_or_blocked_but_not_with_someone_who_leaves(): void
    {
        [$bad, $other] = User::factory()->count(2)->create()->all();
        $scene = function (User $setter) use ($bad, $other): Group {
            $group = $this->group($this->concert(), $this->organizer, [$bad, $other]);
            MeetingPoint::query()->create(['group_id' => $group->id, 'set_by' => $setter->id, 'place' => 'Behind the station', 'at' => now()->addDay()]);

            return $group;
        };
        $place = fn (Group $g): ?string => $this->api($other, 'GET', "/groups/{$g->id}")->assertOk()->json('meetingPoint.place');

        $left = $scene($bad);
        $this->api($bad, 'POST', "/groups/{$left->id}/leave")->assertNoContent();
        $this->assertSame('Behind the station', $place($left));

        $kept = $scene($this->organizer);
        $this->api($this->organizer, 'DELETE', "/groups/{$kept->id}/members/{$bad->id}")->assertOk();
        $this->assertSame('Behind the station', $place($kept));

        $removed = $scene($bad);
        Event::fake([Changed::class]);
        $this->api($this->organizer, 'DELETE', "/groups/{$removed->id}/members/{$bad->id}")->assertOk()->assertJsonPath('meetingPoint', null);
        $this->assertNull($place($removed));
        $this->assertTrue(Event::dispatched(Changed::class)->contains(fn (array $e): bool => in_array($other->id, $e[0]->userIds, true)
            && array_diff(['groups', 'chat'], $e[0]->topics) === []));

        // The organizer blocks: the blocked person goes.
        $blocked = $scene($bad);
        $this->api($this->organizer, 'PUT', "/blocks/{$bad->id}")->assertNoContent();
        $this->assertNull($place($blocked));
    }

    public function test_a_member_who_blocks_another_and_so_leaves_takes_the_meeting_point_along(): void
    {
        [$a, $b, $c] = User::factory()->count(3)->create()->all();
        $group = $this->group($this->concert(), $a, [$b, $c]);
        MeetingPoint::query()->create(['group_id' => $group->id, 'set_by' => $b->id, 'place' => 'North gate', 'at' => now()->addDay()]);
        $this->api($b, 'PUT', "/blocks/{$c->id}")->assertNoContent();
        $this->assertFalse(MeetingPoint::query()->where('group_id', $group->id)->exists());
    }
}
