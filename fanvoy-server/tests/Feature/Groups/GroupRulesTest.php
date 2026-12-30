<?php

declare(strict_types=1);

namespace Tests\Feature\Groups;

use App\Domain\Groups\AgeFit;
use App\Domain\Groups\GroupRules;
use App\Models\Concert;
use App\Models\Group;
use App\Models\User;
use App\Support\ServiceError;
use Closure;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Ported from `group-rules.test.ts`. */
class GroupRulesTest extends TestCase
{
    private Concert $show;

    /** @var array<string, User> */
    private array $people = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->show = $this->concert();
    }

    private function person(string $name): User
    {
        return $this->people[$name] ??= User::factory()->create(['display_name' => $name]);
    }

    /** The first member is the organizer. */
    private function groupWith(string $members, int $maximum = 6, ?Concert $concert = null): Group
    {
        $people = array_map($this->person(...), str_split($members));

        return $this->group($concert ?? $this->show, $people[0], array_slice($people, 1), ['maximum_members' => $maximum]);
    }

    private function ask(Group $group, string $name): string
    {
        return GroupRules::request($group, $this->person($name)->id, '', now())->id;
    }

    private function statusOf(Group $group, string $name): ?string
    {
        return GroupRules::rowOf($group->id, $this->person($name)->id)?->status;
    }

    private function refuses(string $code, Closure $work): void
    {
        try {
            $work();
        } catch (ServiceError $error) {
            $this->assertSame($code, $error->errorCode);

            return;
        }
        $this->fail("Expected {$code}");
    }

    /** @return array<string> */
    private function names(Group $group): array
    {
        return GroupRules::membersOf($group->id)->map(fn ($m) => $m->user()->value('display_name'))->all();
    }

    public function test_status_follows_the_number_of_members(): void
    {
        $this->assertSame(['closed', 'forming', 'forming', 'open', 'open', 'full'],
            array_map(fn (int $n): string => GroupRules::statusFor($n, 6), [0, 1, 2, 3, 5, 6]));
        $this->assertSame('full', GroupRules::statusFor(2, 2));
    }

    public function test_members_are_ordered_by_joining_not_by_asking(): void
    {
        $group = $this->groupWith('ab');
        $asked = $this->membership($group, $this->person('e'), 'requested', now()->subDays(40));
        GroupRules::accept($group, $asked->id, now());
        $this->assertSame(['a', 'b', 'e'], $this->names($group));
    }

    public function test_leaving_passes_the_role_to_the_longest_standing_member(): void
    {
        $group = $this->groupWith('abc');
        GroupRules::endMembership($group, $this->person('b')->id, 'left', now());
        $this->assertSame($this->person('a')->id, $group->refresh()->organizer_id);
        GroupRules::endMembership($group, $this->person('a')->id, 'left', now());
        $this->assertSame([$this->person('c')->id, 'forming'], [$group->refresh()->organizer_id, $group->status]);
        $this->assertSame('left', collect(GroupRules::rowOf($group->id, $this->person('a')->id)->history)->last()['status']);
    }

    public function test_an_empty_group_closes_answers_its_requests_and_stays_closed(): void
    {
        $group = $this->groupWith('a');
        $this->ask($group, 'x');
        GroupRules::endMembership($group, $this->person('a')->id, 'left', now());
        $this->assertSame('closed', $group->refresh()->status);
        $this->assertSame('declined', $this->statusOf($group, 'x'));
        $this->refuses('group_closed', fn () => $this->ask($group, 'y'));
    }

    public function test_a_full_group_opens_again_and_a_stranger_changes_nothing(): void
    {
        $group = $this->groupWith('abcd', 4);
        $this->assertSame('full', $group->status);
        GroupRules::endMembership($group, $this->person('x')->id, 'left', now());
        $this->assertSame('full', $group->refresh()->status);
        GroupRules::endMembership($group, $this->person('d')->id, 'removed', now());
        $this->assertSame('open', $group->refresh()->status);
    }

    public function test_three_open_requests_per_concert(): void
    {
        [$g1, $g2, $g3, $g4] = array_map($this->groupWith(...), ['a', 'b', 'c', 'd']);
        $elsewhere = $this->groupWith('a', 6, $this->concert());
        $first = $this->ask($g1, 'x');
        $this->ask($g2, 'x');
        $this->ask($g3, 'x');
        $this->refuses('too_many_requests', fn () => $this->ask($g4, 'x'));
        $this->ask($elsewhere, 'x');
        GroupRules::decline($g1, $first, now());
        $this->ask($g4, 'x');
        $this->assertSame('requested', $this->statusOf($g4, 'x'));
    }

    public function test_a_removed_person_cannot_ask_again_but_someone_who_left_can(): void
    {
        $group = $this->groupWith('abc');
        GroupRules::endMembership($group, $this->person('b')->id, 'removed', now());
        GroupRules::endMembership($group, $this->person('c')->id, 'left', now());
        $this->refuses('removed_before', fn () => $this->ask($group, 'b'));
        $this->ask($group, 'c');
        $rows = $group->memberships()->where('user_id', $this->person('c')->id)->get();
        $this->assertCount(1, $rows);
        $this->assertSame(['member', 'left', 'requested'], array_column($rows[0]->history, 'status'));
    }

    public function test_refuses_full_groups_repeated_requests_and_people_with_a_group(): void
    {
        $full = $this->groupWith('ab', 2);
        $group = $this->groupWith('c');
        $this->refuses('group_full', fn () => $this->ask($full, 'x'));
        $this->ask($group, 'x');
        $this->refuses('already_requested', fn () => $this->ask($group, 'x'));
        $this->refuses('already_in_group', fn () => $this->ask($group, 'a'));
    }

    public function test_accepting_cancels_the_other_requests_for_that_concert_only(): void
    {
        $g1 = $this->groupWith('ab');
        $g2 = $this->groupWith('c');
        $other = $this->groupWith('d', 6, $this->concert());
        $request = $this->ask($g1, 'x');
        $this->ask($g2, 'x');
        $this->ask($other, 'x');
        GroupRules::accept($g1, $request, now());
        $this->assertSame(['member', 'left', 'requested'], array_map(fn ($g) => $this->statusOf($g, 'x'), [$g1, $g2, $other]));
        $this->assertSame('open', $g1->refresh()->status);
        $this->assertSame($g1->id, GroupRules::groupOf($this->person('x')->id, $this->show->id)?->id);
        $this->assertNull(GroupRules::groupOf($this->person('x')->id, $other->concert_id));
    }

    public function test_the_last_spot_goes_to_one_person(): void
    {
        $group = $this->groupWith('abcde');
        $x = $this->ask($group, 'x');
        $y = $this->ask($group, 'y');
        GroupRules::accept($group, $x, now());
        $this->refuses('group_full', fn () => GroupRules::accept($group, $y, now()));
        $this->assertSame('requested', $this->statusOf($group, 'y'));
        $this->assertCount(6, $this->names($group));
    }

    public function test_a_request_can_be_answered_once(): void
    {
        $group = $this->groupWith('a');
        $request = $this->ask($group, 'x');
        GroupRules::decline($group, $request, now());
        $this->refuses('not_found', fn () => GroupRules::accept($group, $request, now()));
    }

    public function test_cancelling_requests_leaves_memberships_alone(): void
    {
        $g1 = $this->groupWith('x');
        $g2 = $this->groupWith('c');
        $this->membership($g2, $this->person('x'), 'requested');
        GroupRules::cancelRequests($this->person('x')->id, $this->show->id, now());
        $this->assertSame(['member', 'left'], [$this->statusOf($g1, 'x'), $this->statusOf($g2, 'x')]);
    }

    public function test_starting_a_group(): void
    {
        $group = $this->groupWith('a');
        $this->ask($group, 'x');
        $x = $this->person('x')->id;
        $new = GroupRules::found($this->show->id, $x, 'New', 4, now());
        $this->assertSame([$x, 'forming'], [$new->organizer_id, $new->status]);
        $this->assertSame('left', $this->statusOf($group, 'x'));
        $this->refuses('already_in_group', fn () => GroupRules::found($this->show->id, $x, 'Again', 4, now()));
        $this->refuses('invalid', fn () => GroupRules::found($this->show->id, $this->person('y')->id, 'Big', 7, now()));
    }

    public function test_the_maximum_stays_between_the_count_and_six(): void
    {
        $group = $this->groupWith('abc');
        $this->refuses('below_member_count', fn () => GroupRules::setMaximum($group, 2));
        $this->refuses('invalid', fn () => GroupRules::setMaximum($group, 7));
        GroupRules::setMaximum($group, 3);
        $this->assertSame([3, 'full'], [$group->refresh()->maximum_members, $group->status]);
        GroupRules::setMaximum($group, 5);
        $this->assertSame('open', $group->refresh()->status);
    }

    public function test_the_role_passes_only_to_a_member(): void
    {
        $group = $this->groupWith('ab');
        $this->ask($group, 'x');
        $this->refuses('not_found', fn () => GroupRules::passRole($group, $this->person('x')->id));
        GroupRules::passRole($group, $this->person('b')->id);
        $this->assertSame($this->person('b')->id, $group->refresh()->organizer_id);
    }

    public function test_ages_count_full_years_in_utc(): void
    {
        $age = fn (string $born, string $today): int => AgeFit::ageOn(Carbon::parse($born), Carbon::parse($today));
        $this->assertSame([17, 18], [$age('2009-05-05', '2027-05-04'), $age('2009-05-05', '2027-05-05')]);
        $this->assertSame([18, 19], [$age('2008-02-29', '2027-02-28'), $age('2008-02-29', '2027-03-01')]);

        $born = User::factory()->create(['birth_date' => '1997-03-02']);
        $plan = $this->plan($this->person('a'), $this->show, ['age_min' => 30]);
        // Already 2 March in Tokyo, still 1 March in UTC.
        $this->travelTo(Carbon::parse('2027-03-02T05:00:00+09:00'));
        $this->assertFalse(AgeFit::accepts($plan, $born));
        $this->travelTo(Carbon::parse('2027-03-02T00:00:00Z'));
        $this->assertTrue(AgeFit::accepts($plan, $born));
    }
}
