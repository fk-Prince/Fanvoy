<?php

declare(strict_types=1);

namespace App\Domain\Groups;

use App\Models\Group;
use App\Models\MeetingPoint;
use App\Models\Membership;
use App\Support\ConcertLock;
use App\Support\DailyLimit;
use App\Support\ServiceError;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Collection;

/**
 * Who is in which group. A port of `domain/group-rules.ts`, on rows instead of a draft.
 * Every method that changes something must run inside {@see ConcertLock}.
 */
final class GroupRules
{
    public static function statusFor(int $memberCount, int $maximumMembers): string
    {
        return match (true) {
            $memberCount === 0 => 'closed',
            $memberCount >= $maximumMembers => 'full',
            $memberCount >= config('fanvoy.groups.open_from') => 'open',
            default => 'forming',
        };
    }

    /** @return Collection<int, Membership> members only, oldest joiner first */
    public static function membersOf(string $groupId): Collection
    {
        return Membership::query()->where('group_id', $groupId)->where('status', 'member')->get()
            ->sortBy([fn (Membership $a, Membership $b): int => ($a->lastChangeTo('member') ?? $a->created_at) <=> ($b->lastChangeTo('member') ?? $b->created_at)
                ?: $a->id <=> $b->id])->values();
    }

    /** The group this person is a member of for the concert. */
    public static function groupOf(string $userId, string $concertId): ?Group
    {
        $mine = Membership::query()->where('user_id', $userId)->where('concert_id', $concertId)->where('status', 'member')->first();

        return $mine === null ? null : Group::query()->find($mine->group_id);
    }

    /** @return Collection<int, Membership> this person's unanswered requests for the concert */
    public static function openRequests(string $userId, string $concertId): Collection
    {
        return Membership::query()->where('user_id', $userId)->where('concert_id', $concertId)
            ->whereIn('status', ['requested', 'waitlisted'])->orderBy('id')->get();
    }

    public static function cancelRequests(string $userId, string $concertId, DateTimeInterface $at): void
    {
        self::openRequests($userId, $concertId)->each(fn (Membership $m) => self::move($m, 'left', $at));
    }

    public static function move(Membership $membership, string $status, DateTimeInterface $at): void
    {
        $membership->moveTo($status, $at);
        $membership->save();
    }

    /** A closed group stays closed. */
    public static function refresh(Group $group): void
    {
        if ($group->status !== 'closed') {
            $group->status = self::statusFor(self::membersOf($group->id)->count(), $group->maximum_members);
        }
        $group->touch();
    }

    /**
     * Ends a membership. Passes the organizer role to the longest-standing member, closes the group when nobody is left,
     * and recomputes its status. Does nothing if the person is not a member.
     *
     * @param  'left'|'removed'  $status
     */
    public static function endMembership(Group $group, string $userId, string $status, DateTimeInterface $at): void
    {
        $membership = Membership::query()->where('group_id', $group->id)->where('user_id', $userId)->where('status', 'member')->first();
        if ($membership === null) {
            return;
        }
        self::move($membership, $status, $at);
        // Nobody should be led to a place chosen by someone they were separated from. After leaving by choice it stays.
        if ($status === 'removed' || GroupAccess::isHidden($group->id, $userId) || $membership->user()->whereNotNull('suspended_at')->exists()) {
            MeetingPoint::query()->where('group_id', $group->id)->where('set_by', $userId)->delete();
        }
        $next = self::membersOf($group->id)->first();
        if ($next === null) {
            // Nobody is left to answer, and an unanswered request would keep using up one of that person's three.
            Membership::query()->where('group_id', $group->id)->whereIn('status', ['requested', 'waitlisted'])->get()
                ->each(fn (Membership $m) => self::move($m, 'declined', $at));
        } elseif ($group->organizer_id === $userId) {
            $group->organizer_id = $next->user_id;
        }
        self::refresh($group);
    }

    public static function checkSize(int $maximumMembers): void
    {
        if ($maximumMembers < 2 || $maximumMembers > config('fanvoy.groups.maximum_members')) {
            throw new ServiceError('invalid');
        }
    }

    /** This person's row in the group, whatever its status. There is at most one. */
    public static function rowOf(string $groupId, string $userId): ?Membership
    {
        return Membership::query()->where('group_id', $groupId)->where('user_id', $userId)->first();
    }

    public static function isPending(Membership $membership): bool
    {
        return in_array($membership->status, ['requested', 'waitlisted'], true);
    }

    public static function wasRemoved(Membership $membership): bool
    {
        return $membership->status === 'removed' || $membership->lastChangeTo('removed') !== null;
    }

    /** Starts a group with its organizer as the first member and cancels their open requests. */
    public static function found(string $concertId, string $userId, string $name, int $maximumMembers, DateTimeInterface $at): Group
    {
        self::checkSize($maximumMembers);
        if (self::groupOf($userId, $concertId) !== null) {
            throw new ServiceError('already_in_group');
        }
        self::cancelRequests($userId, $concertId, $at);
        $group = Group::query()->create([
            'concert_id' => $concertId, 'name' => $name, 'organizer_id' => $userId, 'maximum_members' => $maximumMembers,
            'status' => self::statusFor(1, $maximumMembers),
        ]);
        self::add($group, $userId, 'member', '', $at);

        return $group;
    }

    /** Asking again after leaving or being declined continues the same row, so its history stays complete. */
    public static function request(Group $group, string $userId, string $note, DateTimeInterface $at): Membership
    {
        self::mustBeOpen($group);
        $mine = self::rowOf($group->id, $userId);
        if ($mine !== null && self::wasRemoved($mine)) {
            throw new ServiceError('removed_before');
        }
        if (self::groupOf($userId, $group->concert_id) !== null) {
            throw new ServiceError('already_in_group');
        }
        if ($mine !== null && self::isPending($mine)) {
            throw new ServiceError('already_requested');
        }
        if ($mine !== null) {
            self::mustBeWelcomeAgain($mine);
        }
        if (self::membersOf($group->id)->count() >= $group->maximum_members) {
            throw new ServiceError('group_full');
        }
        // Requests that a block hides are not in the person's list, so they could neither explain nor cancel them.
        if (self::openRequests($userId, $group->concert_id)->reject(fn (Membership $m): bool => GroupAccess::isHidden($m->group_id, $userId))->count() >= config('fanvoy.groups.maximum_open_requests_per_concert')) {
            throw new ServiceError('too_many_requests');
        }
        if ($mine === null) {
            return self::add($group, $userId, 'requested', $note, $at);
        }
        $mine->note = $note;
        self::move($mine, 'requested', $at);

        return $mine;
    }

    /** Each request brings a note to someone who did not ask for it, so a no counts, and so does every earlier request. */
    private static function mustBeWelcomeAgain(Membership $mine): void
    {
        if ($mine->times_declined >= config('fanvoy.groups.final_decline') || $mine->times_requested >= config('fanvoy.groups.maximum_requests_per_group')) {
            throw new ServiceError('removed_before');
        }
        $from = $mine->declined_at?->copy()->addDays(config('fanvoy.groups.days_to_wait_after_decline'));
        if ($from?->isFuture()) {
            throw new ServiceError('too_many_attempts', ['retryAfter' => DailyLimit::secondsUntil($from)]);
        }
    }

    /** Counts the members at this moment. */
    public static function accept(Group $group, string $membershipId, DateTimeInterface $at): void
    {
        self::mustBeOpen($group);
        $request = self::pendingById($group->id, $membershipId);
        if (self::membersOf($group->id)->count() >= min($group->maximum_members, config('fanvoy.groups.maximum_members'))) {
            throw new ServiceError('group_full');
        }
        if (self::groupOf($request->user_id, $group->concert_id) !== null) {
            throw new ServiceError('already_in_group');
        }
        self::move($request, 'member', $at);
        self::cancelRequests($request->user_id, $group->concert_id, $at);
        self::refresh($group);
    }

    public static function decline(Group $group, string $membershipId, DateTimeInterface $at): void
    {
        self::move(self::pendingById($group->id, $membershipId), 'declined', $at);
    }

    public static function setMaximum(Group $group, int $maximumMembers): void
    {
        self::mustBeOpen($group);
        self::checkSize($maximumMembers);
        if ($maximumMembers < self::membersOf($group->id)->count()) {
            throw new ServiceError('below_member_count');
        }
        $group->maximum_members = $maximumMembers;
        self::refresh($group);
    }

    public static function passRole(Group $group, string $userId): void
    {
        self::mustBeOpen($group);
        if (! GroupAccess::isMember($group->id, $userId)) {
            throw new ServiceError('not_found');
        }
        $group->organizer_id = $userId;
        $group->touch();
    }

    private static function mustBeOpen(Group $group): void
    {
        if ($group->status === 'closed') {
            throw new ServiceError('group_closed');
        }
    }

    private static function pendingById(string $groupId, string $membershipId): Membership
    {
        return Membership::query()->whereKey($membershipId)->where('group_id', $groupId)
            ->whereIn('status', ['requested', 'waitlisted'])->first() ?? throw new ServiceError('not_found');
    }

    private static function add(Group $group, string $userId, string $status, string $note, DateTimeInterface $at): Membership
    {
        $row = new Membership(['group_id' => $group->id, 'user_id' => $userId, 'concert_id' => $group->concert_id, 'note' => $note]);
        self::move($row, $status, $at);

        return $row;
    }
}
