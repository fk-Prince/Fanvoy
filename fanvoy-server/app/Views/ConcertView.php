<?php

declare(strict_types=1);

namespace App\Views;

use App\Domain\Concerts\Standing;
use App\Domain\Groups\GroupAccess;
use App\Models\Artist;
use App\Models\Concert;
use App\Support\Iso;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Arr;

final class ConcertView
{
    /** @return array<string, mixed> */
    public static function of(Concert $concert, ?string $viewerId): array
    {
        return self::many(new Collection([$concert]), $viewerId)[0];
    }

    /**
     * @param  Collection<int, Concert>  $concerts
     * @return array<int, array<string, mixed>>
     */
    public static function many(Collection $concerts, ?string $viewerId): array
    {
        $concerts->loadMissing(['venue', 'artists']);
        $concerts->loadCount([
            'plans as going_count' => fn ($q) => $q->where('status', 'active'),
            // Only what this person may see, or the number would tell that a group is hidden from them. A guest gets none,
            // because the difference would tell the same.
            ...($viewerId === null ? [] : [
                'groups as open_group_count' => fn ($q) => GroupAccess::onlyVisible($q->whereIn('groups.status', ['forming', 'open']), $viewerId),
            ]),
        ]);
        $standings = Standing::many($concerts, $viewerId);

        return $concerts->map(function (Concert $concert) use ($standings, $viewerId): array {
            ['closedReason' => $closed, 'forAdder' => $forAdder, 'hidesDetails' => $hidden] = $standings[$concert->id];
            $venue = $concert->venue;

            return [
                'id' => $concert->id,
                'name' => self::name($concert),
                'artists' => $concert->artists->map(ArtistView::of(...))->values()->all(),
                'venue' => [
                    'id' => $venue->id, 'name' => $hidden ? '' : $venue->name, 'city' => $venue->city, 'country' => $venue->country,
                    'timeZone' => $venue->time_zone, 'latitude' => $venue->latitude, 'longitude' => $venue->longitude,
                    'createdAt' => Iso::instant($venue->created_at), 'updatedAt' => Iso::instant($venue->updated_at),
                ],
                'startsAt' => Iso::instant($concert->starts_at),
                'endsAt' => Iso::instant($concert->ends_at),
                'status' => $concert->removed_at === null ? $concert->status : 'cancelled',
                'kind' => $concert->kind,
                'officialUrl' => $hidden ? null : $concert->official_url,
                'goingCount' => (int) $concert->getAttribute('going_count'),
                'openGroupCount' => $viewerId === null ? null : (int) $concert->getAttribute('open_group_count'),
                'joinable' => $closed === null ? ['ok' => true] : ['ok' => false, 'reason' => $closed],
                'unchecked' => ! $concert->checked,
                'addedByMe' => $forAdder,
            ];
        })->values()->all();
    }

    public static function name(Concert $concert): string
    {
        return $concert->title ?? self::joinNames($concert->artists->map(fn (Artist $a): string => $a->name)->all());
    }

    /**
     * "A", "A and B", "A, B, and C".
     *
     * @param  array<string>  $names
     */
    public static function joinNames(array $names): string
    {
        return Arr::join($names, ', ', count($names) > 2 ? ', and ' : ' and ');
    }
}
