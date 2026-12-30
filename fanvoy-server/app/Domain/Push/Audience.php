<?php

declare(strict_types=1);

namespace App\Domain\Push;

use App\Domain\Chat\Unread;
use App\Domain\Groups\GroupAccess;
use App\Domain\Groups\GroupRules;
use App\Domain\Safety\Blocks;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Message;
use App\Models\Plan;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;

/** Who may be told, going by how things are now and not by how they were when it happened. */
final class Audience
{
    /** @return Builder<User> */
    public static function of(Kind $kind, string $subjectId, ?string $personId): Builder
    {
        $people = User::query()->whereNull('suspended_at')->whereNotNull('profile_completed_at')
            ->whereRaw("settings->'notifications'->>? IS DISTINCT FROM 'false'", [$kind->setting()]);

        return match ($kind) {
            Kind::RequestReceived => $people->whereIn('id', self::organizer($subjectId, (string) $personId)),
            Kind::RequestAccepted => $people->whereIn('id', self::requester($subjectId, (string) $personId, 'member')),
            Kind::RequestDeclined => $people->whereIn('id', self::requester($subjectId, (string) $personId, 'declined')),
            Kind::Message => $people->whereIn('id', self::readers($subjectId)),
            Kind::ConcertChanged => $people->whereIn('id', Plan::query()->select('user_id')
                ->where('concert_id', $subjectId)->where('status', 'active')),
        };
    }

    /** @return array<string> */
    private static function organizer(string $groupId, string $requesterId): array
    {
        $group = Group::query()->find($groupId);
        if ($group === null || ! self::has($groupId, $requesterId, 'requested') || self::suspended($requesterId)
            || ! self::has($groupId, $group->organizer_id, 'member') || Blocks::between($group->organizer_id, $requesterId)) {
            return [];
        }

        return [$group->organizer_id];
    }

    /** @return array<string> */
    private static function requester(string $groupId, string $requesterId, string $status): array
    {
        if (! self::has($groupId, $requesterId, $status)) {
            return [];
        }

        // A group with someone blocked in it does not exist for this person.
        return GroupAccess::isHidden($groupId, $requesterId) ? [] : [$requesterId];
    }

    /** @return array<string> members who have not read the message yet */
    private static function readers(string $messageId): array
    {
        $message = Message::query()->find($messageId);
        if ($message === null || self::suspended($message->sender_id)) {
            return [];
        }

        return GroupRules::membersOf($message->group_id)
            ->whereNotIn('user_id', [$message->sender_id, ...Blocks::idsFor($message->sender_id)])
            ->filter(fn (Membership $m): bool => $message->sent_at->gt(Unread::since($m)))
            ->pluck('user_id')->values()->all();
    }

    private static function has(string $groupId, string $userId, string $status): bool
    {
        return Membership::query()->where('group_id', $groupId)->where('user_id', $userId)->where('status', $status)->exists();
    }

    private static function suspended(string $userId): bool
    {
        return User::query()->whereKey($userId)->whereNotNull('suspended_at')->exists();
    }
}
