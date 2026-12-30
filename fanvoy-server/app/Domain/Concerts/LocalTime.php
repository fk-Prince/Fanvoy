<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

use DateTimeInterface;
use DateTimeZone;
use Illuminate\Support\Carbon;

/** Dates and times on the clock at a venue. The same rules as `domain/time.ts` in the app. */
final class LocalTime
{
    /** Calendar date of an instant as seen in a time zone. */
    public static function date(DateTimeInterface $at, string $timeZone): string
    {
        return Carbon::instance($at)->setTimezone(TimeZoneAt::usable($timeZone))->format('Y-m-d');
    }

    /**
     * Turns a wall-clock date and time at a venue into an instant.
     * When clocks change, a skipped time moves forward by the gap, and a repeated time means its first occurrence.
     */
    public static function toUtc(string $date, int $hour, int $minute, string $timeZone): Carbon
    {
        $zone = new DateTimeZone(TimeZoneAt::usable($timeZone));
        $wanted = Carbon::parse(sprintf('%s %02d:%02d:00', $date, $hour, $minute), 'UTC')->getTimestamp();
        $offsetAt = fn (int $second): int => $zone->getOffset(Carbon::createFromTimestampUTC($second));
        $before = $offsetAt($wanted - 86_400);
        $after = $offsetAt($wanted + 86_400);
        $early = $wanted - $before;
        $late = $wanted - $after;
        $onlyLateExists = $offsetAt($early) !== $before && $offsetAt($late) === $after;

        return Carbon::createFromTimestampUTC($onlyLateExists ? $late : $early);
    }

    public static function isDate(mixed $value): bool
    {
        return is_string($value) && preg_match('/^(\d{4})-(\d\d)-(\d\d)$/D', $value, $part) === 1
            && checkdate((int) $part[2], (int) $part[3], (int) $part[1]);
    }
}
