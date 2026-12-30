<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use App\Domain\Groups\GroupAccess;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Support\ConcertLock;
use App\Support\ServiceError;
use Closure;
use Illuminate\Support\Facades\DB;

/** Who may read a chat and who may add to it, right now. */
final class ChatAccess
{
    /**
     * The only way into a chat: throws unless the viewer is a member right now.
     * A stranger from whom the group is hidden learns nothing more here than anywhere else.
     */
    public static function enter(string $viewerId, string $groupId): Membership
    {
        $group = Group::query()->find($groupId);
        if ($group === null) {
            throw new ServiceError('not_found');
        }
        $membership = Membership::query()->where('group_id', $group->id)->where('user_id', $viewerId)->where('status', 'member')->first();
        if ($membership === null) {
            throw new ServiceError(GroupAccess::canSee($group->id, $viewerId) ? 'not_allowed' : 'not_found');
        }

        return $membership->setRelation('group', $group);
    }

    /**
     * For what only one person at a time may change in a group. Whoever comes second sees what the first one did.
     *
     * @template T
     *
     * @param  Closure(Group): T  $work
     * @return T
     */
    public static function changing(string $viewerId, string $groupId, Closure $work): mixed
    {
        $concertId = self::enter($viewerId, $groupId)->group->concert_id;

        return Unlogged::run(fn (): mixed => ConcertLock::run($concertId, function () use ($viewerId, $groupId, $work): mixed {
            $group = self::enter($viewerId, $groupId)->group;
            self::requireOpen($group);

            return $work($group);
        }));
    }

    /**
     * For what everyone may do at once. The group may be closed: `$work` decides whether that matters.
     *
     * @template T
     *
     * @param  Closure(Group): T  $work
     * @return T
     */
    public static function writing(string $viewerId, Group $group, Closure $work): mixed
    {
        return Unlogged::run(fn (): mixed => DB::transaction(function () use ($viewerId, $group, $work): mixed {
            // Everyone who writes may hold this at once, but ConcertLock waits for it and it waits for ConcertLock:
            // nobody can be removed, and nothing closed, between the check and the insert.
            DB::table('concerts')->where('id', $group->concert_id)->sharedLock()->value('id');

            return $work(self::enter($viewerId, $group->id)->group);
        }, 3));
    }

    public static function requireOpen(Group $group): void
    {
        $reason = self::closedReason($group, $group->concert);
        if ($reason !== null) {
            throw new ServiceError($reason);
        }
    }

    /** Why nothing can be added to this chat, or null when it is open. */
    public static function closedReason(Group $group, Concert $concert): ?string
    {
        return match (true) {
            $group->status === 'closed' => 'group_closed',
            $concert->status === 'cancelled', $concert->removed_at !== null => 'concert_closed',
            default => null,
        };
    }

    /** @return array<string> */
    public static function memberIds(string $groupId): array
    {
        return Membership::query()->where('group_id', $groupId)->where('status', 'member')->pluck('user_id')->all();
    }
}
