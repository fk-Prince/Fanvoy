<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

use App\Models\Artist;
use App\Support\OutsideAddress;
use App\Support\ServiceError;
use Illuminate\Support\Carbon;

/** What a fan fills in, checked, with the time zone and the instants worked out from the pin. */
final readonly class ConcertInput
{
    private function __construct(
        public string $artist,
        public string $venue,
        public string $city,
        public string $country,
        public float $latitude,
        public float $longitude,
        public string $date,
        public string $timeZone,
        public Carbon $startsAt,
        public Carbon $endsAt,
        public string $officialUrl,
    ) {}

    /** @param  array<mixed>  $body */
    public static function from(array $body): self
    {
        $artist = Input::line($body['artist'] ?? null, 80);
        $venue = Input::line($body['venue'] ?? null, 80);
        $city = Input::line($body['city'] ?? null, 80);
        $country = $body['country'] ?? null;
        $latitude = self::number($body['pin'] ?? null, 'latitude', -90, 90);
        $longitude = self::number($body['pin'] ?? null, 'longitude', -180, 180);
        $date = $body['date'] ?? null;
        $hour = self::number($body['time'] ?? null, 'hour', 0, 23);
        $minute = self::number($body['time'] ?? null, 'minute', 0, 59);
        $link = OfficialLink::clean($body['officialUrl'] ?? null);

        if ($artist === null || $venue === null || $city === null || $link === null
            || ! is_string($country) || preg_match('/^[a-z]{2}$/iD', $country) !== 1
            || $latitude === null || $longitude === null || ! LocalTime::isDate($date)
            || $hour === null || floor($hour) !== $hour || $minute === null || floor($minute) !== $minute
            // The official link has its own field and its own checks.
            || OutsideAddress::leadsElsewhere($artist) || OutsideAddress::leadsElsewhere($venue) || OutsideAddress::leadsElsewhere($city)
            // Some single characters unfold into many. The column for comparing names has room for 160.
            || mb_strlen(Artist::key($artist)) > 160) {
            throw new ServiceError('invalid');
        }

        $timeZone = TimeZoneAt::find($latitude, $longitude);
        $startsAt = LocalTime::toUtc($date, (int) $hour, (int) $minute, $timeZone);
        // The person's own "today" can be one day ahead of UTC, so count from where the day starts first.
        $furthest = now('Pacific/Kiritimati')->addDays(config('fanvoy.fan_concerts.furthest_days'))->format('Y-m-d');
        if ($startsAt->lte(now()) || $date > $furthest) {
            throw new ServiceError('invalid');
        }

        return new self(
            $artist, $venue, $city, strtoupper($country), $latitude, $longitude, $date, $timeZone, $startsAt,
            $startsAt->copy()->addHours(config('fanvoy.fan_concerts.assumed_hours')), $link,
        );
    }

    /** @return array<string, string|float> */
    public function venueFields(): array
    {
        return [
            'name' => $this->venue, 'city' => $this->city, 'country' => $this->country, 'time_zone' => $this->timeZone,
            'latitude' => $this->latitude, 'longitude' => $this->longitude,
        ];
    }

    /** Only real JSON numbers: text such as "12" is refused, as in the app. */
    private static function number(mixed $from, string $name, int $minimum, int $maximum): ?float
    {
        $value = is_array($from) ? $from[$name] ?? null : null;

        return (is_int($value) || is_float($value)) && $value >= $minimum && $value <= $maximum ? (float) $value : null;
    }
}
