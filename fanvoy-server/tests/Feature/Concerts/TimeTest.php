<?php

declare(strict_types=1);

namespace Tests\Feature\Concerts;

use App\Domain\Concerts\LocalTime;
use App\Domain\Concerts\TimeZoneAt;
use App\Support\Iso;
use DateTimeZone;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class TimeTest extends TestCase
{
    #[DataProvider('clocks')]
    public function test_a_clock_time_becomes_an_instant(string $zone, string $date, int $hour, int $minute, string $expected): void
    {
        $this->assertSame($expected, Iso::instant(LocalTime::toUtc($date, $hour, $minute, $zone)));
    }

    /** From `__tests__/time.test.ts` in the app. */
    public static function clocks(): array
    {
        return [
            ['America/New_York', '2027-01-15', 19, 30, '2027-01-16T00:30:00.000Z'],
            ['America/New_York', '2027-07-15', 19, 30, '2027-07-15T23:30:00.000Z'],
            ['Europe/London', '2027-01-15', 19, 30, '2027-01-15T19:30:00.000Z'],
            ['Europe/London', '2027-07-15', 19, 30, '2027-07-15T18:30:00.000Z'],
            ['Australia/Sydney', '2027-01-15', 19, 30, '2027-01-15T08:30:00.000Z'],
            ['Australia/Sydney', '2027-07-15', 19, 30, '2027-07-15T09:30:00.000Z'],
            ['Asia/Tokyo', '2027-07-15', 0, 0, '2027-07-14T15:00:00.000Z'],
            ['Asia/Kolkata', '2027-07-15', 19, 30, '2027-07-15T14:00:00.000Z'],
            // The hours on both sides of a clock change.
            ['America/New_York', '2027-03-14', 1, 30, '2027-03-14T06:30:00.000Z'],
            ['America/New_York', '2027-03-14', 3, 30, '2027-03-14T07:30:00.000Z'],
            ['America/New_York', '2027-11-07', 0, 30, '2027-11-07T04:30:00.000Z'],
            ['America/New_York', '2027-11-07', 2, 30, '2027-11-07T07:30:00.000Z'],
            ['Europe/London', '2027-03-28', 0, 30, '2027-03-28T00:30:00.000Z'],
            ['Europe/London', '2027-03-28', 2, 30, '2027-03-28T01:30:00.000Z'],
            ['Europe/London', '2027-10-31', 0, 30, '2027-10-30T23:30:00.000Z'],
            ['Europe/London', '2027-10-31', 2, 30, '2027-10-31T02:30:00.000Z'],
            ['Australia/Sydney', '2027-04-04', 1, 30, '2027-04-03T14:30:00.000Z'],
            ['Australia/Sydney', '2027-04-04', 3, 30, '2027-04-03T17:30:00.000Z'],
            ['Australia/Sydney', '2027-10-03', 1, 30, '2027-10-02T15:30:00.000Z'],
            ['Australia/Sydney', '2027-10-03', 3, 30, '2027-10-02T16:30:00.000Z'],
            // A time skipped by the clock change moves forward.
            ['America/New_York', '2027-03-14', 2, 30, '2027-03-14T07:30:00.000Z'],
            ['Europe/London', '2027-03-28', 1, 30, '2027-03-28T01:30:00.000Z'],
            ['Australia/Sydney', '2027-10-03', 2, 30, '2027-10-02T16:30:00.000Z'],
            // The first of two equal clock times.
            ['America/New_York', '2027-11-07', 1, 30, '2027-11-07T05:30:00.000Z'],
            ['Europe/London', '2027-10-31', 1, 30, '2027-10-31T00:30:00.000Z'],
            ['Australia/Sydney', '2027-04-04', 2, 30, '2027-04-03T15:30:00.000Z'],
        ];
    }

    public function test_it_gives_back_the_same_clock_time_and_date(): void
    {
        $at = LocalTime::toUtc('2027-08-20', 20, 5, 'America/Sao_Paulo');
        $this->assertSame('2027-08-20 20:05', $at->setTimezone('America/Sao_Paulo')->format('Y-m-d H:i'));
        foreach ([
            ['2027-03-14T15:30:00Z', 'Asia/Tokyo', '2027-03-15'], ['2027-03-14T15:30:00Z', 'Europe/London', '2027-03-14'],
            ['2027-01-01T04:59:00Z', 'America/New_York', '2026-12-31'], ['2027-01-01T05:00:00Z', 'America/New_York', '2027-01-01'],
        ] as [$instant, $zone, $date]) {
            $this->assertSame($date, LocalTime::date(Carbon::parse($instant), $zone));
        }
    }

    /** `time-zones.json` holds the answers of the app's own library: random spots, both sides of borders and corners of the map. */
    public function test_a_spot_has_the_same_zone_as_in_the_app(): void
    {
        ['zones' => $zones, 'points' => $points] = json_decode((string) file_get_contents(__DIR__.'/time-zones.json'), true);
        $this->assertGreaterThan(1900, count($points));
        foreach ($points as [$latitude, $longitude, $zone]) {
            $this->assertSame($zones[$zone], TimeZoneAt::lookup($latitude, $longitude), "{$latitude}, {$longitude}");
        }
    }

    public function test_this_server_can_calculate_with_every_zone(): void
    {
        foreach ((require resource_path('tz-lookup/data.php'))['zones'] as $zone) {
            $this->assertSame($zone, (new DateTimeZone(TimeZoneAt::usable($zone)))->getName());
        }
        $this->assertSame('UTC', TimeZoneAt::usable('Mars/Olympus_Mons'));
    }
}
