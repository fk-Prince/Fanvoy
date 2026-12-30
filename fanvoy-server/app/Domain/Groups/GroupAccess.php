<?php

declare(strict_types=1);

namespace App\Domain\Groups;

use App\Domain\Safety\Blocks;
use App\Models\Group;
use App\Models\Membership;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\JoinClause;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Whether someone may see or run a group. */
final class GroupAccess
{
    /** An id that is unknown, malformed or hidden from this person gives the same answer. */
    public static function visible(string $groupId, string $viewerId): Group
    {
        $group = Str::isUuid($groupId) ? self::onlyVisible(Group::query()->whereKey($groupId), $viewerId)->first() : null;

        return $group ?? throw new ServiceError('not_found');
    }

    /**
     * Leaves out what this person must not find out about: groups with a member across a block, and groups where the age
     * limits of the viewer or of a member do not fit, unless the viewer is in it or waits for an answer.
     * One rule for one group and for counting many. {@see AgeFit} says the same for someone who joins.
     *
     * @template T of Builder
     *
     * @param  T  $groups
     * @return T
     */
    public static function onlyVisible(Builder $groups, string $viewerId): Builder
    {
        // The concert follows from the group. Named as well, or for one concert the database may go through the members of all.
        $members = fn () => DB::table('memberships as m')->whereColumn('m.group_id', 'groups.id')
            ->whereColumn('m.concert_id', 'groups.concert_id')->where('m.status', 'member');
        $years = fn (string $person): string => "extract(year from age(?::date, {$person}.birth_date))";
        $today = Iso::date(now()->utc());

        // Two plain "not exists": inside an "or" the database would go through the members once for every group.
        return $groups
            ->whereNotExists($members()->whereIn('m.user_id', DB::table('blocks')->where('blocked_id', $viewerId)->select('blocker_id')
                ->unionAll(DB::table('blocks')->where('blocker_id', $viewerId)->select('blocked_id'))))
            ->whereNotExists($members()
                ->join('users as them', 'them.id', '=', 'm.user_id')
                ->join('plans as theirs', fn (JoinClause $on) => $on->on('theirs.user_id', '=', 'm.user_id')
                    ->on('theirs.concert_id', '=', 'm.concert_id')->where('theirs.status', 'active'))
                ->join('users as me', fn (JoinClause $on) => $on->where('me.id', $viewerId))
                ->leftJoin('plans as mine', fn (JoinClause $on) => $on->on('mine.user_id', '=', 'me.id')
                    ->on('mine.concert_id', '=', 'm.concert_id')->where('mine.status', 'active'))
                ->whereNotIn('m.group_id', DB::table('memberships as own')->where('own.user_id', $viewerId)
                    ->whereIn('own.status', ['member', 'requested', 'waitlisted'])->select('own.group_id'))
                ->where(fn ($q) => $q
                    ->whereRaw("({$years('me')} between theirs.age_min and theirs.age_max) is not true", [$today])
                    ->orWhereRaw("(mine.id is null or {$years('them')} between mine.age_min and mine.age_max) is not true", [$today])));
    }

    public static function canSee(string $groupId, string $viewerId): bool
    {
        return self::onlyVisible(Group::query()->whereKey($groupId), $viewerId)->exists();
    }

    /** The group, if the viewer runs it right now. */
    public static function organized(string $groupId, string $viewerId): Group
    {
        $group = self::visible($groupId, $viewerId);
        if ($group->organizer_id !== $viewerId || ! self::isMember($group->id, $viewerId)) {
            throw new ServiceError('not_allowed');
        }

        return $group;
    }

    /** A block in either direction with any member hides the whole group. */
    public static function isHidden(string $groupId, string $viewerId): bool
    {
        return self::hiddenAmong([$groupId], $viewerId) !== [];
    }

    /**
     * {@see self::isHidden()} for many groups at once.
     *
     * @param  array<string>  $groupIds
     * @return array<string> those that are hidden
     */
    public static function hiddenAmong(array $groupIds, string $viewerId): array
    {
        $blocked = $groupIds === [] ? [] : Blocks::idsFor($viewerId);

        return $blocked === [] ? [] : Membership::query()->whereIn('group_id', $groupIds)->where('status', 'member')
            ->whereIn('user_id', $blocked)->distinct()->pluck('group_id')->all();
    }

    public static function isMember(string $groupId, string $userId): bool
    {
        return Membership::query()->where('group_id', $groupId)->where('user_id', $userId)->where('status', 'member')->exists();
    }
}
