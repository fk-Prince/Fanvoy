<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Models\Group;
use App\Models\Membership;

final class Audience
{
    /**
     * Whose screens may be showing this person: the members of their groups, the organizers they asked, and their own other devices.
     *
     * @return array<string>
     */
    public static function of(string $userId): array
    {
        $groups = fn (array $statuses) => Membership::query()->select('group_id')->where('user_id', $userId)->whereIn('status', $statuses);

        return collect([$userId])
            ->merge(Membership::query()->whereIn('group_id', $groups(['member']))->where('status', 'member')->pluck('user_id'))
            ->merge(Group::query()->whereIn('id', $groups(['requested', 'waitlisted']))->pluck('organizer_id'))
            ->unique()->values()->all();
    }
}
