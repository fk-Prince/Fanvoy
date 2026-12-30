<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

use App\Support\ConcertLock;
use Illuminate\Support\Facades\DB;

/**
 * Adding, changing and tidying up concerts take turns until the transaction ends. Without this, requests sent at the
 * same moment could pass the daily limit together or store one show twice.
 * Always take it after {@see ConcertLock}, never before, so that two requests cannot wait for each other.
 */
final class CatalogLock
{
    private const int KEY = 7_203_001;

    public static function take(): void
    {
        DB::select('select pg_advisory_xact_lock(?)', [self::KEY]);
    }
}
