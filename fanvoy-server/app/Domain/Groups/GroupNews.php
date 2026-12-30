<?php

declare(strict_types=1);

namespace App\Domain\Groups;

use App\Models\Group;
use App\Models\Membership;
use App\Support\Changes;
use DateTimeInterface;

/** Tells the right people's apps that a group changed. */
final class GroupNews
{
    /**
     * @param  array<'chat'|'groups'>  $topics
     * @param  array<string>  $also  people who are not, or no longer, members
     */
    public static function tell(string $groupId, array $topics, array $also = []): void
    {
        Changes::notify([...self::people($groupId, ['member']), ...$also], $topics);
    }

    /** {@see GroupRules::endMembership()}, and everyone it concerns is told. */
    public static function endMembership(Group $group, string $userId, string $status, DateTimeInterface $at): void
    {
        $waiting = self::people($group->id, ['requested', 'waitlisted']);
        GroupRules::endMembership($group, $userId, $status, $at);
        self::tell($group->id, ['groups', 'chat'], [$userId]);
        if ($group->status === 'closed') {
            // Their request was just answered, because nobody is left to do it.
            Changes::notify($waiting, ['groups']);
        }
    }

    /** {@see GroupRules::cancelRequests()}, and the organizers who were asked are told. */
    public static function cancelRequests(string $userId, string $concertId, DateTimeInterface $at): void
    {
        $asked = self::organizersAsked($userId, $concertId);
        GroupRules::cancelRequests($userId, $concertId, $at);
        Changes::notify($asked, ['groups']);
    }

    /** @return array<string> */
    public static function organizersAsked(string $userId, string $concertId): array
    {
        return Group::query()->whereKey(GroupRules::openRequests($userId, $concertId)->pluck('group_id'))->pluck('organizer_id')->all();
    }

    /**
     * @param  array<string>  $statuses
     * @return array<string>
     */
    private static function people(string $groupId, array $statuses): array
    {
        return Membership::query()->where('group_id', $groupId)->whereIn('status', $statuses)->pluck('user_id')->all();
    }
}
