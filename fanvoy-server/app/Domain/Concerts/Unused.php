<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

use Illuminate\Support\Facades\DB;

/** Rows made only for a concert that is gone or changed. */
final class Unused
{
    /**
     * Deletes those of these artists and venues that nothing uses any more. Must run in a transaction.
     *
     * @param  array<string>  $artistIds
     * @param  array<string>  $venueIds
     */
    public static function drop(array $artistIds, array $venueIds = []): void
    {
        CatalogLock::take();
        DB::table('artists')->whereIn('id', $artistIds)
            ->whereNotExists(fn ($q) => $q->from('artist_concert')->whereColumn('artist_id', 'artists.id'))
            ->whereNotExists(fn ($q) => $q->from('favorite_artists')->whereColumn('artist_id', 'artists.id'))
            ->delete();
        DB::table('venues')->whereIn('id', $venueIds)
            ->whereNotExists(fn ($q) => $q->from('concerts')->whereColumn('venue_id', 'venues.id'))
            ->delete();
    }
}
