<?php

declare(strict_types=1);

namespace App\Views;

use App\Models\MeetingPoint;
use App\Support\Iso;

/** Only for confirmed members of the group. */
final class MeetingPointView
{
    /** @return array<string, mixed> */
    public static function of(MeetingPoint $point): array
    {
        return [
            'id' => $point->id, 'groupId' => $point->group_id, 'setBy' => $point->set_by,
            'place' => $point->place, 'at' => Iso::instant($point->at), 'note' => $point->note,
            'pin' => $point->latitude === null || $point->longitude === null ? null
                : ['latitude' => $point->latitude, 'longitude' => $point->longitude],
            'createdAt' => Iso::instant($point->created_at), 'updatedAt' => Iso::instant($point->updated_at),
        ];
    }
}
