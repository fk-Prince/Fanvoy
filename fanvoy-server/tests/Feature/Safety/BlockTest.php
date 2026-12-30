<?php

declare(strict_types=1);

namespace Tests\Feature\Safety;

use App\Domain\Groups\GroupAccess;
use App\Domain\Safety\Blocks;
use App\Domain\Safety\Moderation;
use App\Events\Changed;
use App\Models\Admin;
use App\Models\Block;
use App\Models\Group;
use App\Models\Membership;
use App\Models\User;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Tests\TestCase;

class BlockTest extends TestCase
{
    private User $me;

    private User $ana;

    private User $ben;

    protected function setUp(): void
    {
        parent::setUp();
        [$this->me, $this->ana, $this->ben] = User::factory()->count(3)->create();
    }

    private function statusOf(Group $group, User $user): ?string
    {
        return Membership::query()->where('group_id', $group->id)->where('user_id', $user->id)->value('status');
    }

    private function blockThem(User $viewer, User $other): void
    {
        $this->api($viewer, 'PUT', "/blocks/{$other->id}")->assertNoContent();
    }

    public function test_a_block_hides_both_people_from_each_other(): void
    {
        $theirs = $this->group($this->concert(), $this->ana);
        $mine = $this->group($this->concert(), $this->me);
        $this->blockThem($this->me, $this->ana);

        $this->assertTrue(Blocks::between($this->me->id, $this->ana->id));
        $this->assertTrue(Blocks::between($this->ana->id, $this->me->id));
        $this->assertTrue(GroupAccess::isHidden($theirs->id, $this->me->id));
        $this->assertTrue(GroupAccess::isHidden($mine->id, $this->ana->id));
        $this->assertCode('not_found', $this->api($this->me, 'GET', "/groups/{$theirs->id}"));
        $this->assertCode('not_found', $this->api($this->ana, 'GET', "/groups/{$mine->id}"));
    }

    public function test_the_blocked_person_is_not_told(): void
    {
        Event::fake([Changed::class]);
        $this->blockThem($this->ana, $this->me);
        $this->api($this->me, 'GET', '/blocks')->assertOk()->assertExactJson([]);

        $topics = Event::dispatched(Changed::class, fn (Changed $e): bool => in_array($this->me->id, $e->userIds, true))
            ->flatMap(fn (array $call): array => $call[0]->topics)->unique()->values()->all();
        $this->assertSame([], $topics);
    }

    public function test_the_viewer_leaves_every_shared_group(): void
    {
        $shared = $this->group($this->concert(), $this->ana, [$this->ben, $this->me]);
        $cancelled = $this->group($this->concert(['status' => 'cancelled']), $this->ana, [$this->me]);
        $other = $this->group($this->concert(), $this->ben, [$this->me]);
        $this->assertSame('open', $shared->status);
        $this->blockThem($this->me, $this->ana);

        $this->assertSame('left', $this->statusOf($shared, $this->me));
        $this->assertSame('left', $this->statusOf($cancelled, $this->me));
        $this->assertSame('member', $this->statusOf($shared, $this->ana));
        $this->assertSame('member', $this->statusOf($other, $this->me));
        $this->assertSame('forming', $shared->refresh()->status);
    }

    public function test_in_a_group_the_viewer_organizes_the_blocked_person_is_removed(): void
    {
        $group = $this->group($this->concert(), $this->me, [$this->ana, $this->ben]);
        $this->blockThem($this->me, $this->ana);
        $this->assertSame('removed', $this->statusOf($group, $this->ana));
        $this->assertSame('member', $this->statusOf($group, $this->me));
        $this->assertSame($this->me->id, $group->refresh()->organizer_id);
    }

    public function test_requests_between_them_end(): void
    {
        $theirs = $this->group($this->concert(), $this->ben, [$this->ana]);
        $this->membership($theirs, $this->me, 'requested');
        $mine = $this->group($this->concert(), $this->me);
        $this->membership($mine, $this->ana, 'requested');
        $this->blockThem($this->me, $this->ana);
        $this->assertSame('left', $this->statusOf($theirs, $this->me));
        $this->assertSame('declined', $this->statusOf($mine, $this->ana));
    }

    public function test_a_request_to_a_group_the_viewer_does_not_run_is_left_to_its_organizer(): void
    {
        $group = $this->group($this->concert(), $this->ben, [$this->me]);
        $this->membership($group, $this->ana, 'requested');
        $this->blockThem($this->me, $this->ana);
        $this->assertSame('requested', $this->statusOf($group, $this->ana));
    }

    public function test_it_is_stored_once_and_separates_again_when_repeated(): void
    {
        $this->blockThem($this->me, $this->ana);
        $group = $this->group($this->concert(), $this->ana, [$this->me]);
        $this->api($this->me, 'PUT', '/blocks/'.Str::upper($this->ana->id))->assertNoContent();
        $this->assertSame(1, Block::query()->count());
        $this->assertSame('left', $this->statusOf($group, $this->me));
    }

    public function test_nobody_can_block_themselves_or_something_that_is_not_an_id(): void
    {
        $this->assertCode('invalid', $this->api($this->me, 'PUT', "/blocks/{$this->me->id}")->assertStatus(422));
        $this->assertCode('not_found', $this->api($this->me, 'PUT', '/blocks/u-none')->assertStatus(404));
        $this->assertSame(0, Block::query()->count());
    }

    public function test_someone_who_was_blocked_first_can_still_block_back(): void
    {
        $this->block($this->ana, $this->me);
        $this->blockThem($this->me, $this->ana);
        $this->assertSame(2, Block::query()->count());
    }

    public function test_unblocking_removes_only_the_viewers_own_block(): void
    {
        $this->blockThem($this->me, $this->ana);
        $this->blockThem($this->ana, $this->me);
        $this->api($this->me, 'GET', '/blocks')
            ->assertExactJson([['id' => $this->ana->id, 'displayName' => $this->ana->display_name, 'photoUri' => null]]);
        $this->api($this->me, 'DELETE', "/blocks/{$this->ana->id}")->assertNoContent();
        $this->api($this->me, 'GET', '/blocks')->assertExactJson([]);
        $this->assertTrue(Blocks::between($this->me->id, $this->ana->id));

        $this->api($this->ana, 'DELETE', "/blocks/{$this->me->id}")->assertNoContent();
        $this->assertFalse(Blocks::between($this->me->id, $this->ana->id));
    }

    public function test_nobody_can_tell_a_hidden_person_from_an_id_that_belongs_to_nobody(): void
    {
        $this->ana->update(['photo_path' => 'photos/a.jpg']);
        $this->block($this->ana, $this->me);
        $this->ben->update(['suspended_at' => now()]);
        $hidden = [$this->ana->id, $this->ben->id, User::factory()->withoutProfile()->create()->id, (string) Str::uuid()];
        Event::fake([Changed::class]);
        $answers = [];
        foreach ($hidden as $id) {
            $answers[] = $this->api($this->me, 'PUT', "/blocks/{$id}")->assertNoContent()->getContent();
            $this->api($this->me, 'PUT', "/blocks/{$id}")->assertNoContent();
            $this->travel(1)->seconds();
        }
        $this->assertSame(['', '', '', ''], $answers);
        $told = Event::dispatched(Changed::class, fn (Changed $e): bool => in_array($this->me->id, $e->userIds, true));
        $this->assertCount(8, $told);
        $this->api($this->me, 'GET', '/blocks')->assertExactJson(array_map(
            fn (string $id): array => ['id' => $id, 'displayName' => __('safety.hidden_person'), 'photoUri' => null], $hidden,
        ));
        foreach ($hidden as $id) {
            $this->api($this->me, 'DELETE', "/blocks/{$id}")->assertNoContent();
        }
        $this->api($this->me, 'GET', '/blocks')->assertExactJson([]);
        $this->assertTrue(Blocks::between($this->me->id, $this->ana->id));
    }

    public function test_the_list_keeps_the_name_from_the_moment_of_blocking_and_never_a_photo(): void
    {
        $name = $this->ana->display_name;
        $this->ana->update(['photo_path' => 'photos/a.jpg']);
        $this->blockThem($this->me, $this->ana);
        $expected = [['id' => $this->ana->id, 'displayName' => $name, 'photoUri' => null]];
        $this->api($this->me, 'GET', '/blocks')->assertExactJson($expected);
        // Nothing in the list changes when the other person blocks back, is suspended or takes another name.
        $this->blockThem($this->ana, $this->me);
        $this->ana->update(['display_name' => 'Renamed', 'suspended_at' => now()]);
        $this->blockThem($this->me, $this->ana);
        $this->api($this->me, 'GET', '/blocks')->assertExactJson($expected);
    }

    public function test_unblocking_says_the_same_whether_or_not_there_was_a_block(): void
    {
        $this->block($this->ana, $this->me);
        foreach ([$this->ana->id, $this->ben->id, (string) Str::uuid(), 'nobody'] as $id) {
            $this->api($this->me, 'DELETE', "/blocks/{$id}")->assertNoContent();
        }
        $this->assertSame(1, Block::query()->count());
    }

    public function test_guests_and_people_without_a_profile_are_refused(): void
    {
        $noProfile = User::factory()->withoutProfile()->create();
        $suspended = User::factory()->create(['suspended_at' => now()]);
        foreach ([['GET', '/blocks'], ['PUT', "/blocks/{$this->ana->id}"], ['DELETE', "/blocks/{$this->ana->id}"]] as [$method, $path]) {
            $this->assertCode('not_signed_in', $this->api(null, $method, $path)->assertStatus(401));
            $this->assertCode('profile_required', $this->api($noProfile, $method, $path)->assertStatus(403));
            $this->assertCode('account_suspended', $this->api($suspended, $method, $path)->assertStatus(403));
        }
    }

    public function test_a_meeting_point_goes_even_when_its_author_left_first(): void
    {
        [$owner, $bad, $member] = User::factory()->count(3)->create();
        $point = ['place' => 'Behind the station', 'at' => now()->addDays(5)->utc()->format('Y-m-d\TH:i:s\Z'), 'note' => '', 'pin' => null];
        $make = function (User $member) use ($owner, $bad, $point): Group {
            $group = $this->group($this->concert(), $owner, [$bad, $member]);
            $this->api($bad, 'PUT', "/groups/{$group->id}/meeting-point", $point)->assertOk();
            $this->api($bad, 'POST', "/groups/{$group->id}/leave")->assertNoContent();

            return $group;
        };
        $place = fn (Group $group): ?string => $this->api($owner, 'GET', "/groups/{$group->id}")->assertOk()->json('meetingPoint.place');
        [$one, $two] = [$make($member), $make($member)];
        // Someone else's group is not the business of the one who blocks.
        $elsewhere = $this->group($this->concert(), $bad, [User::factory()->create()]);
        $this->api($bad, 'PUT', "/groups/{$elsewhere->id}/meeting-point", $point)->assertOk();
        // Leaving by choice changes nothing.
        $this->assertSame(['Behind the station', 'Behind the station'], [$place($one), $place($two)]);

        $this->travel(1)->minutes();
        Event::fake([Changed::class]);
        $this->blockThem($member, $bad);
        $this->assertSame([null, null], [$place($one), $place($two)]);
        $this->assertDatabaseCount('meeting_points', 1);
        Event::assertDispatched(Changed::class, fn (Changed $e): bool => in_array($owner->id, $e->userIds, true) && in_array('groups', $e->topics, true));
        Event::assertNotDispatched(Changed::class, fn (Changed $e): bool => in_array($bad->id, $e->userIds, true));

        // Nobody here has blocked them.
        $three = $make(User::factory()->create());
        $this->assertSame('Behind the station', $place($three));
        Moderation::suspend(Admin::query()->create(['name' => 'Mo', 'email' => 'mo@example.com', 'password' => 'a long test password']), $bad->refresh(), 'Threats');
        $this->assertNull($place($three));
        $this->assertDatabaseCount('meeting_points', 0);
    }

    public function test_a_member_gets_no_hint_when_someone_who_waits_blocks_them(): void
    {
        [$owner, $member, $asks] = User::factory()->count(3)->create();
        $group = $this->group($this->concert(), $owner, [$member]);
        $this->membership($group, $asks, 'requested');
        Event::fake([Changed::class]);
        $this->blockThem($asks, $member);
        $this->assertSame('left', $this->statusOf($group, $asks));
        $told = Event::dispatched(Changed::class)->flatMap(fn (array $e): array => $e[0]->userIds)->unique()->sort()->values()->all();
        $this->assertSame(collect([$owner->id, $asks->id])->sort()->values()->all(), $told);
    }
}
