<?php

declare(strict_types=1);

namespace Tests\Feature\Live;

use App\Events\Changed;
use App\Models\Message;
use App\Models\User;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Tests\TestCase;

/** A hint at the moment of a block would give the block away, unless the person sees something change anyway. */
class BlockHintTest extends TestCase
{
    private User $me;

    private User $other;

    protected function setUp(): void
    {
        parent::setUp();
        [$this->me, $this->other] = User::factory()->count(2)->create()->all();
    }

    /** @return array<string> topics the other person's app hears */
    private function heard(string $method): array
    {
        Event::fake([Changed::class]);
        $this->api($this->me, $method, "/blocks/{$this->other->id}")->assertNoContent();
        $topics = fn (User $user): array => Event::dispatched(Changed::class, fn (Changed $e): bool => in_array($user->id, $e->userIds, true))
            ->flatMap(fn (array $call): array => $call[0]->topics)->unique()->sort()->values()->all();
        $this->assertSame(['chat', 'groups', 'safety'], $topics($this->me));

        return $topics($this->other);
    }

    public function test_a_person_without_a_shared_group_hears_nothing(): void
    {
        $this->assertSame([], $this->heard('PUT'));
        $this->assertSame([], $this->heard('DELETE'));
        $concert = $this->concert();
        $this->group($concert, $this->me);
        $this->group($concert, $this->other);
        $this->assertSame([], $this->heard('PUT'));
        $this->assertSame([], $this->heard('DELETE'));
    }

    public function test_a_shared_group_that_ends_is_told_once(): void
    {
        $this->group($this->concert(), $this->other, [$this->me]);
        $this->assertSame(['chat', 'groups'], $this->heard('PUT'));
        $this->assertSame([], $this->heard('PUT'));
        $this->assertSame([], $this->heard('DELETE'));
    }

    public function test_a_request_that_the_block_ends_is_told(): void
    {
        $group = $this->group($this->concert(), $this->me);
        $this->membership($group, $this->other, 'requested');
        $this->assertSame(['groups'], $this->heard('PUT'));
    }

    public function test_a_request_to_a_group_that_disappears_and_comes_back_is_told(): void
    {
        $group = $this->group($this->concert(), User::factory()->create(), [$this->me]);
        $this->membership($group, $this->other, 'requested');
        $this->assertSame(['groups'], $this->heard('PUT'));
        $this->assertSame(['groups'], $this->heard('DELETE'));
    }

    public function test_messages_that_disappear_from_a_chat_and_come_back_are_told(): void
    {
        $group = $this->group($this->concert(), $this->other);
        $this->membership($group, $this->me, 'left');
        Message::query()->create(['id' => (string) Str::uuid(), 'group_id' => $group->id, 'sender_id' => $this->me->id, 'text' => 'Hi', 'sent_at' => now()]);
        $this->assertSame(['chat'], $this->heard('PUT'));
        $this->assertSame(['chat'], $this->heard('DELETE'));
    }

    public function test_nothing_changes_for_someone_who_has_blocked_the_viewer_as_well(): void
    {
        $group = $this->group($this->concert(), User::factory()->create(), [$this->me]);
        $this->membership($group, $this->other, 'requested');
        $this->block($this->other, $this->me);
        $this->assertSame([], $this->heard('PUT'));
        $this->assertSame([], $this->heard('DELETE'));
    }
}
