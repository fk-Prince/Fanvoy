<?php

declare(strict_types=1);

namespace App\Support;

use DateTimeInterface;
use Illuminate\Support\Carbon;

final class Iso
{
    /** The one way instants leave the server: UTC with milliseconds. */
    public static function instant(DateTimeInterface $at): string
    {
        return Carbon::instance($at)->utc()->format('Y-m-d\TH:i:s.v\Z');
    }

    public static function date(DateTimeInterface $date): string
    {
        return $date->format('Y-m-d');
    }
}
