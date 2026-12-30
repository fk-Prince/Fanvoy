<?php

declare(strict_types=1);

namespace App\Support;

use Closure;
use Illuminate\Support\Facades\DB;

/**
 * Everything that changes who goes where for a concert takes turns. Two people asking for the last place, or a block
 * during a request, are then decided one after the other instead of both seeing the old state.
 */
final class ConcertLock
{
    /**
     * @template T
     *
     * @param  string|array<string>  $concertIds
     * @param  Closure(): T  $work
     * @return T
     */
    public static function run(string|array $concertIds, Closure $work): mixed
    {
        $ids = array_values(array_unique((array) $concertIds));
        // Always the same order, so two people can never wait for each other.
        sort($ids);

        return DB::transaction(function () use ($ids, $work): mixed {
            if ($ids !== []) {
                DB::table('concerts')->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->pluck('id');
            }

            return $work();
        }, 3);
    }
}
