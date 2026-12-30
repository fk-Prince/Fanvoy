<?php

declare(strict_types=1);

namespace Tests\Feature\Groups;

use App\Domain\Groups\GroupRules;
use App\Domain\Push\SendPush;
use App\Events\Changed;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Plan;
use App\Models\Report;
use App\Models\User;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** Ported from `groups-service.test.ts`, with the cases that only a server has. */
class GroupsApiTest extends TestCase
{
    private User $me;

    private Concert $show;

    protected function setUp(): void
    {
        parent::setUp();
        $this->me = User::factory()->create(['display_name' => 'Me']);
        $this->show = $this->concert();
        $this->plan($this->me, $this->show);
    }

    /** @return array<User> */
    private function people(int $count): array
    {
        return User::factory()->count($count)->create()->all();
    }

    private function answer(Group $group, Membership $request, bool $accept = true, ?User $as = null)
    {
        return $this->api($as ?? $this->me, 'POST', "/groups/{$group->id}/requests/{$request->id}", ['accept' => $accept]);
    }

    private function ask(Group $group, mixed $note = '', ?User $as = null)
    {
        return $this->api($as ?? $this->me, 'POST', "/groups/{$group->id}/request", ['note' => $note]);
    }

    private function planOf(User $user): Plan
    {
        return Plan::query()->where('user_id', $user->id)->where('concert_id', $this->show->id)->firstOrFail();
    }

    // ---------- Who gets in at all ----------

    public function test_every_endpoint_needs_an_account_and_a_profile(): void
    {
        [$a] = $this->people(1);
        $group = $this->group($this->show, $a);
        $request = $this->membership($group, $this->me, 'requested');
        $endpoints = [
            ['POST', "/concerts/{$this->show->id}/groups"], ['GET', "/groups/{$group->id}"], ['PUT', "/groups/{$group->id}"],
            ['POST', "/groups/{$group->id}/request"], ['DELETE', "/groups/{$group->id}/request"],
            ['POST', "/groups/{$group->id}/requests/{$request->id}"], ['POST', "/groups/{$group->id}/leave"],
            ['DELETE', "/groups/{$group->id}/members/{$a->id}"], ['POST', "/groups/{$group->id}/organizer"],
        ];
        $new = User::factory()->withoutProfile()->create();
        $suspended = User::factory()->create(['suspended_at' => now()]);
        foreach ($endpoints as [$method, $path]) {
            $this->assertCode('not_signed_in', $this->api(null, $method, $path)->assertStatus(401));
            $this->assertCode('profile_required', $this->api($new, $method, $path)->assertStatus(403));
            $this->assertCode('account_suspended', $this->api($suspended, $method, $path)->assertStatus(403));
        }
    }

    public function test_unknown_and_malformed_ids(): void
    {
        [$a] = $this->people(1);
        $mine = $this->group($this->show, $this->me, [$a]);
        foreach ([(string) Str::uuid(), 'nothing', "1' OR '1'='1"] as $id) {
            $id = rawurlencode($id);
            foreach ([['GET', ''], ['PUT', ''], ['POST', '/request'], ['DELETE', '/request'], ['POST', "/requests/{$id}"], ['DELETE', "/members/{$a->id}"], ['POST', '/organizer']] as [$method, $end]) {
                $this->assertCode('not_found', $this->api($this->me, $method, "/groups/{$id}{$end}", ['accept' => true, 'name' => 'X', 'maximumMembers' => 4, 'note' => '', 'userId' => $a->id]));
            }
            $this->assertCode('not_allowed', $this->api($this->me, 'POST', "/groups/{$id}/leave"));
            $this->assertCode('not_found', $this->api($this->me, 'POST', "/groups/{$mine->id}/requests/{$id}", ['accept' => true]));
            $this->assertCode('not_found', $this->api($this->me, 'DELETE', "/groups/{$mine->id}/members/{$id}"));
            $this->assertCode('not_found', $this->api($this->me, 'POST', "/groups/{$mine->id}/organizer", ['userId' => rawurldecode($id)]));
            $this->assertCode('not_found', $this->api($this->me, 'POST', "/concerts/{$id}/groups", ['name' => 'X', 'maximumMembers' => 4]));
        }
        foreach ([null, 5, ['x']] as $bad) {
            $this->assertCode('invalid', $this->api($this->me, 'POST', "/groups/{$mine->id}/organizer", ['userId' => $bad]));
        }
    }

    // ---------- Creating ----------

    public function test_creating_makes_the_viewer_organizer_of_one_group_per_concert(): void
    {
        [$a] = $this->people(1);
        $asked = $this->membership($this->group($this->show, $a), $this->me, 'requested');
        $input = ['name' => "  Our\u{0000}\u{202E}s \n", 'maximumMembers' => 4];
        $this->api($this->me, 'POST', "/concerts/{$this->show->id}/groups", $input)->assertOk()
            ->assertJson(['name' => 'Ours', 'status' => 'forming', 'maximumMembers' => 4, 'openSpots' => 3, 'viewer' => ['kind' => 'organizer'], 'requests' => [], 'meetingPoint' => null]);
        $this->assertSame('left', $asked->refresh()->status);
        $this->assertCode('already_in_group', $this->api($this->me, 'POST', "/concerts/{$this->show->id}/groups", $input)->assertStatus(409));
    }

    public function test_creating_needs_a_plan_a_joinable_concert_and_valid_input(): void
    {
        $input = ['name' => 'Ours', 'maximumMembers' => 4];
        $create = fn (string $id, array $more = []) => $this->api($this->me, 'POST', "/concerts/{$id}/groups", [...$input, ...$more]);
        $this->assertCode('concert_closed', $create($this->concert(['status' => 'cancelled'])->id));
        $this->assertCode('concert_closed', $create($this->concert(['starts_at' => now()->subDays(3), 'ends_at' => now()->subDays(2)])->id));
        $this->assertCode('concert_closed', $create($this->concert(['removed_at' => now()])->id));
        $this->assertCode('plan_required', $create($this->concert()->id));
        foreach ([1, 7, 4.5, '4', null, true, [4]] as $size) {
            $this->assertCode('invalid', $create($this->show->id, ['maximumMembers' => $size]));
        }
        foreach (['', '  ', "\u{200B}\u{200D}", "\u{3164}", "\u{0007}", str_repeat('x', 61), null, 5, ['x']] as $name) {
            $this->assertCode('invalid', $create($this->show->id, ['name' => $name]));
        }
        $this->assertSame(0, Group::query()->count());
        $create($this->show->id, ['name' => str_repeat('é', 60)])->assertOk();
    }

    public function test_a_concert_under_review_takes_no_new_groups_or_requests(): void
    {
        [$a, $b, $c] = $this->people(3);
        $group = $this->group($this->show, $a);
        $mine = $this->membership($group, $b, 'requested');
        $this->show->update(['checked' => false]);
        foreach ([$a, $b, $c] as $reporter) {
            Report::query()->create(['reporter_id' => $reporter->id, 'target_type' => 'concert', 'target_id' => $this->show->id, 'reason' => 'fake']);
        }
        $this->assertCode('concert_closed', $this->api($this->me, 'POST', "/concerts/{$this->show->id}/groups", ['name' => 'X', 'maximumMembers' => 4]));
        $this->assertCode('concert_closed', $this->ask($group));
        $this->assertCode('concert_closed', $this->answer($group, $mine, true, $a));
        $this->answer($group, $mine, false, $a)->assertOk();
    }

    // ---------- Asking ----------

    public function test_asking_cancelling_and_asking_again_continue_one_row(): void
    {
        [$a] = $this->people(1);
        $group = $this->group($this->show, $a);
        $this->ask($group, " Hello\u{0000} ")->assertOk()->assertJson(['viewer' => ['kind' => 'requested'], 'requests' => []]);
        $this->assertSame('Hello', Membership::query()->where('user_id', $this->me->id)->value('note'));
        $this->assertCode('already_requested', $this->ask($group));
        $this->api($this->me, 'DELETE', "/groups/{$group->id}/request")->assertOk()->assertJson(['viewer' => ['kind' => 'none']]);
        $this->assertCode('not_found', $this->api($this->me, 'DELETE', "/groups/{$group->id}/request"));
        $this->ask($group)->assertOk();
        $rows = Membership::query()->where('user_id', $this->me->id)->get();
        $this->assertCount(1, $rows);
        $this->assertSame(['requested', 'left', 'requested'], array_column($rows[0]->history, 'status'));
        $this->assertSame('', $rows[0]->note);
    }

    public function test_up_to_three_open_requests(): void
    {
        $groups = array_map(fn (User $u): Group => $this->group($this->show, $u), $this->people(4));
        foreach (array_slice($groups, 0, 3) as $group) {
            $this->ask($group)->assertOk();
        }
        $this->assertCode('too_many_requests', $this->ask($groups[3]));
        $this->api($this->me, 'DELETE', "/groups/{$groups[0]->id}/request")->assertOk();
        $this->ask($groups[3])->assertOk();
    }

    public function test_asking_is_refused(): void
    {
        [$a, $b, $c, $d, $e] = $this->people(5);
        $removed = $this->group($this->show, $a);
        $this->membership($removed, $this->me, 'removed');
        $this->assertCode('removed_before', $this->ask($removed));

        $cancelled = $this->concert(['status' => 'cancelled']);
        $this->plan($this->me, $cancelled);
        $this->assertCode('concert_closed', $this->ask($this->group($cancelled, $b)));

        $group = $this->group($this->show, $c);
        foreach ([str_repeat('x', 201), 5, ['x'], true] as $note) {
            $this->assertCode('invalid', $this->ask($group, $note));
        }
        $this->assertCode('group_full', $this->ask($this->group($this->show, $d, [$e], ['maximum_members' => 2])));
        $this->assertCode('group_closed', $this->ask($this->group($this->show, $b, [], ['status' => 'closed'])));

        $this->planOf($this->me)->update(['status' => 'withdrawn']);
        $this->assertCode('plan_required', $this->ask($group));
        $this->assertSame(1, Membership::query()->where('user_id', $this->me->id)->count());
        $this->ask($group, str_repeat('x', 200), $a)->assertStatus(409);
    }

    public function test_age_limits_work_both_ways_store_nothing_and_give_no_reason(): void
    {
        Event::fake([Changed::class]);
        [$a, $b, $c] = $this->people(3);
        $group = $this->group($this->show, $a, [$b]);
        $this->planOf($b)->update(['age_min' => 60, 'age_max' => 70]);
        $this->assertCode('not_found', $this->ask($group)->assertStatus(404));

        $other = $this->group($this->show, $c);
        $this->planOf($this->me)->update(['age_min' => 60, 'age_max' => 70]);
        $this->assertCode('not_found', $this->ask($other)->assertStatus(404));

        $this->assertSame(0, Membership::query()->where('user_id', $this->me->id)->count());
        Event::assertNotDispatched(Changed::class);
    }

    public function test_an_age_mismatch_keeps_an_earlier_row_as_it_was(): void
    {
        [$a] = $this->people(1);
        $group = $this->group($this->show, $a);
        $row = $this->membership($group, $this->me, 'declined');
        $this->planOf($a)->update(['age_min' => 60]);
        $this->assertCode('not_found', $this->ask($group, 'Please'));
        $this->assertSame(['declined', '', 1], [$row->refresh()->status, $row->note, count($row->history)]);
    }

    // ---------- Blocks ----------

    /** @return array<string, array{bool}> */
    public static function directions(): array
    {
        return ['the viewer blocked a member' => [true], 'a member blocked the viewer' => [false]];
    }

    #[DataProvider('directions')]
    public function test_a_block_hides_the_group_everywhere(bool $byMe): void
    {
        [$a, $b] = $this->people(2);
        $group = $this->group($this->show, $a, [$b]);
        $this->ask($group)->assertOk();
        $byMe ? $this->block($this->me, $b) : $this->block($b, $this->me);
        foreach ([['GET', ''], ['PUT', ''], ['POST', '/request'], ['DELETE', "/members/{$b->id}"], ['POST', '/organizer']] as [$method, $end]) {
            $this->assertCode('not_found', $this->api($this->me, $method, "/groups/{$group->id}{$end}", ['note' => '', 'name' => 'X', 'maximumMembers' => 4, 'userId' => $b->id]));
        }
        // The request can still be taken back, and the answer does not show the group.
        $answer = $this->api($this->me, 'DELETE', "/groups/{$group->id}/request")->assertOk();
        $this->assertSame('null', $answer->getContent());
        $this->assertSame('left', Membership::query()->where('user_id', $this->me->id)->value('status'));
    }

    #[DataProvider('directions')]
    public function test_accepting_checks_blocks_with_every_member_again(bool $byMember): void
    {
        [$a, $e] = $this->people(2);
        $group = $this->group($this->show, $this->me, [$a]);
        $request = $this->membership($group, $e, 'requested');
        $byMember ? $this->block($a, $e) : $this->block($e, $a);
        $this->assertCode('blocked', $this->answer($group, $request));
        $this->answer($group, $request, false)->assertOk();
        $this->assertSame('declined', $request->refresh()->status);
    }

    public function test_the_organizer_does_not_see_requests_across_a_block_or_from_a_suspended_person(): void
    {
        [$a, $b, $c] = $this->people(3);
        $group = $this->group($this->show, $this->me);
        $requests = array_map(fn (User $u): Membership => $this->membership($group, $u, 'requested'), [$a, $b, $c]);
        $this->block($a, $this->me);
        $b->update(['suspended_at' => now()]);
        $shown = $this->api($this->me, 'GET', "/groups/{$group->id}")->assertOk()->json('requests');
        $this->assertSame([$requests[2]->id], array_column($shown, 'membershipId'));
        $this->assertCode('blocked', $this->answer($group, $requests[0]));
        $this->assertCode('not_found', $this->answer($group, $requests[1]));
    }

    // ---------- Answering ----------

    public function test_accepting_cancels_that_persons_other_requests(): void
    {
        [$a, $e] = $this->people(2);
        $group = $this->group($this->show, $this->me);
        $other = $this->membership($this->group($this->show, $a), $e, 'requested');
        $request = $this->membership($group, $e, 'requested');
        $view = $this->answer($group, $request)->assertOk()->json();
        $this->assertSame([$this->me->id, $e->id], array_column($view['members'], 'id'));
        $this->assertSame([], $view['requests']);
        $this->assertSame('left', $other->refresh()->status);
        $this->assertCode('not_found', $this->answer($group, $request));
    }

    public function test_accepting_checks_ages_plan_and_space_again(): void
    {
        [$a, $young, $strict, $gone, $last, $late] = $this->people(6);
        $group = $this->group($this->show, $this->me, [$a]);
        [$r1, $r2, $r3, $r4, $r5] = array_map(fn (User $u): Membership => $this->membership($group, $u, 'requested'), [$young, $strict, $gone, $last, $late]);
        $this->planOf($a)->update(['age_min' => 23]);
        $young->update(['birth_date' => now()->subYears(20)->toDateString()]);
        $this->planOf($strict)->update(['age_min' => 60, 'age_max' => 70]);
        $this->planOf($gone)->update(['status' => 'withdrawn']);
        $this->assertCode('blocked', $this->answer($group, $r1));
        $this->assertCode('blocked', $this->answer($group, $r2));
        $this->assertCode('not_found', $this->answer($group, $r3));
        $group->update(['maximum_members' => 3]);
        $this->answer($group, $r4)->assertOk()->assertJson(['status' => 'full', 'openSpots' => 0]);
        $this->assertCode('group_full', $this->answer($group, $r5));
        foreach ([null, 'true', 1, []] as $bad) {
            $this->assertCode('invalid', $this->api($this->me, 'POST', "/groups/{$group->id}/requests/{$r5->id}", ['accept' => $bad]));
        }
    }

    public function test_a_request_to_another_group_cannot_be_answered(): void
    {
        [$a, $e] = $this->people(2);
        $mine = $this->group($this->show, $this->me);
        $theirs = $this->membership($this->group($this->show, $a), $e, 'requested');
        $this->assertCode('not_found', $this->answer($mine, $theirs));
        $this->assertCode('not_found', $this->answer($mine, $theirs, false));
        $this->assertSame('requested', $theirs->refresh()->status);
    }

    // ---------- Running a group ----------

    public function test_only_the_organizer_responds_edits_removes_or_passes_the_role(): void
    {
        [$a, $b, $e, $stranger] = $this->people(4);
        $group = $this->group($this->show, $a, [$this->me, $b]);
        $request = $this->membership($group, $e, 'requested');
        foreach ([$this->me, $stranger, $e] as $someone) {
            $this->assertCode('not_allowed', $this->answer($group, $request, true, $someone));
            $this->assertCode('not_allowed', $this->answer($group, $request, false, $someone));
            $this->assertCode('not_allowed', $this->api($someone, 'PUT', "/groups/{$group->id}", ['name' => 'X', 'maximumMembers' => 6]));
            $this->assertCode('not_allowed', $this->api($someone, 'DELETE', "/groups/{$group->id}/members/{$b->id}"));
            $this->assertCode('not_allowed', $this->api($someone, 'POST', "/groups/{$group->id}/organizer", ['userId' => $someone->id]));
            $this->assertSame([], $this->api($someone, 'GET', "/groups/{$group->id}")->assertOk()->json('requests'));
        }
    }

    public function test_editing(): void
    {
        [$a, $b] = $this->people(2);
        $group = $this->group($this->show, $this->me, [$a, $b]);
        $edit = fn (mixed $name, mixed $size) => $this->api($this->me, 'PUT', "/groups/{$group->id}", ['name' => $name, 'maximumMembers' => $size]);
        $this->assertCode('below_member_count', $edit('X', 2));
        $this->assertCode('invalid', $edit('  ', 4));
        $this->assertCode('invalid', $edit('X', 7));
        $this->assertSame('Front row friends', $group->refresh()->name);
        $edit(' New name ', 3)->assertOk()->assertJson(['name' => 'New name', 'maximumMembers' => 3, 'status' => 'full', 'openSpots' => 0]);
        $this->assertSame(['New name', 'full'], [$group->refresh()->name, $group->status]);
    }

    public function test_removing_passing_the_role_and_leaving(): void
    {
        [$a, $b, $c, $h] = $this->people(4);
        $group = $this->group($this->show, $this->me, [$a, $b, $c]);
        $remove = fn (string $id) => $this->api($this->me, 'DELETE', "/groups/{$group->id}/members/{$id}");
        $this->assertCode('invalid', $remove($this->me->id));
        $this->assertCode('invalid', $remove(strtoupper($this->me->id)));
        $this->assertCode('not_found', $remove($h->id));
        $this->assertSame([$this->me->id, $b->id, $c->id], array_column($remove($a->id)->assertOk()->json('members'), 'id'));
        $this->assertCode('removed_before', $this->ask($group, '', $a));
        $this->assertCode('not_found', $this->api($this->me, 'POST', "/groups/{$group->id}/organizer", ['userId' => $h->id]));
        $this->api($this->me, 'POST', "/groups/{$group->id}/organizer", ['userId' => $c->id])->assertOk()->assertJson(['viewer' => ['kind' => 'member']]);
        $this->assertCode('not_allowed', $remove($b->id));
        $this->api($this->me, 'POST', "/groups/{$group->id}/leave")->assertNoContent();
        $this->api($this->me, 'GET', "/groups/{$group->id}")->assertOk()->assertJson(['viewer' => ['kind' => 'none']]);
        $this->assertCode('not_allowed', $this->api($this->me, 'POST', "/groups/{$group->id}/leave")->assertStatus(403));
    }

    public function test_when_the_organizer_leaves_the_longest_standing_member_takes_over_and_the_last_one_closes_the_group(): void
    {
        [$a, $b, $x] = $this->people(3);
        $group = $this->group($this->show, $this->me, [$a, $b]);
        $waiting = $this->membership($group, $x, 'requested');
        $this->api($this->me, 'POST', "/groups/{$group->id}/leave")->assertNoContent();
        $this->assertSame($a->id, $group->refresh()->organizer_id);
        $this->api($a, 'POST', "/groups/{$group->id}/leave")->assertNoContent();
        $this->api($b, 'POST', "/groups/{$group->id}/leave")->assertNoContent();
        $this->assertSame(['closed', 'declined'], [$group->refresh()->status, $waiting->refresh()->status]);
    }

    public function test_someone_can_leave_a_group_that_a_block_hides(): void
    {
        [$a] = $this->people(1);
        $group = $this->group($this->show, $a, [$this->me]);
        $this->block($a, $this->me);
        $this->api($this->me, 'POST', "/groups/{$group->id}/leave")->assertNoContent();
        $this->assertNull(GroupRules::groupOf($this->me->id, $this->show->id));
    }

    public function test_the_meeting_point_and_private_facts_stay_inside(): void
    {
        [$a, $e] = $this->people(2);
        $group = $this->group($this->show, $a, [$this->me]);
        $group->meetingPoint()->create(['set_by' => $a->id, 'place' => 'North gate', 'at' => now()->addDays(30)]);
        $this->membership($group, $e, 'requested');
        $this->api($this->me, 'GET', "/groups/{$group->id}")->assertOk()->assertJsonPath('meetingPoint.place', 'North gate');
        $seen = $this->api($e, 'GET', "/groups/{$group->id}")->assertOk()->assertJsonPath('meetingPoint', null)->getContent();
        foreach (['birthDate', 'gender', 'email', 'North gate', 'ageRange', 'originCity'] as $private) {
            $this->assertStringNotContainsString($private, $seen);
        }
    }

    // ---------- Telling people ----------

    /** @return array<string, array<string>> person to the topics they were told about */
    private function told(): array
    {
        $told = [];
        foreach (Event::dispatched(Changed::class) as [$event]) {
            foreach ($event->userIds as $id) {
                $told[$id] = array_values(array_unique([...($told[$id] ?? []), ...$event->topics]));
            }
        }

        return $told;
    }

    public function test_changes_reach_those_they_concern_and_nobody_else(): void
    {
        [$a, $b, $e, $f] = $this->people(4);
        $group = $this->group($this->show, $a, [$b]);
        $other = $this->group($this->show, $f);
        $this->membership($other, $this->me, 'requested');

        Event::fake([Changed::class]);
        $this->ask($group)->assertOk();
        $this->assertEqualsCanonicalizing([$a->id, $this->me->id], array_keys($this->told()));

        Event::fake([Changed::class]);
        $request = GroupRules::rowOf($group->id, $this->me->id);
        $this->answer($group, $request, true, $a)->assertOk();
        $this->assertEqualsCanonicalizing([$a->id, $b->id, $this->me->id, $f->id], array_keys($this->told()));
        $this->assertSame(['groups', 'chat'], $this->told()[$b->id]);
        $this->assertSame(['groups'], $this->told()[$f->id]);

        Event::fake([Changed::class]);
        $this->api($a, 'DELETE', "/groups/{$group->id}/members/{$b->id}")->assertOk();
        $this->assertEqualsCanonicalizing([$a->id, $b->id, $this->me->id], array_keys($this->told()));
        $this->assertSame(['groups', 'chat'], $this->told()[$b->id]);

        Event::fake([Changed::class]);
        $declined = $this->membership($group, $e, 'requested');
        $this->answer($group, $declined, false, $a)->assertOk();
        $this->assertEqualsCanonicalizing([$a->id, $e->id], array_keys($this->told()));
    }

    public function test_phones_ring_for_a_request_and_its_answer_but_not_for_every_repeat(): void
    {
        config(['fanvoy.push.enabled' => true]);
        Bus::fake([SendPush::class]);
        [$a] = $this->people(1);
        $group = $this->group($this->show, $a);
        $this->ask($group)->assertOk();
        $this->api($this->me, 'DELETE', "/groups/{$group->id}/request")->assertOk();
        $this->ask($group)->assertOk();
        Bus::assertDispatchedTimes(SendPush::class, 1);
        $this->api($this->me, 'DELETE', "/groups/{$group->id}/request")->assertOk();
        $this->travel(61)->minutes();
        $this->ask($group)->assertOk();
        Bus::assertDispatchedTimes(SendPush::class, 2);
        $this->answer($group, GroupRules::rowOf($group->id, $this->me->id), false, $a)->assertOk();
        Bus::assertDispatchedTimes(SendPush::class, 3);
    }
}
