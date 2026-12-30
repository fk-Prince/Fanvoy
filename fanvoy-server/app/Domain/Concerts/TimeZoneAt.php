<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

use DateTimeZone;
use Throwable;

/**
 * The IANA time zone at a spot. A port of `@photostructure/tz-lookup`, which the app uses, on the same packed map
 * (`resources/tz-lookup`), so both always agree. Close to a border it can be the neighbor's.
 */
final class TimeZoneAt
{
    /** Zones with a new name or a recent split, and the older one with the same clock, for servers with old zone data. */
    private const array OLDER_NAMES = [
        'America/Ciudad_Juarez' => 'America/Denver',
        'America/Coyhaique' => 'America/Punta_Arenas',
        'America/Nuuk' => 'America/Godthab',
        'Asia/Qostanay' => 'Asia/Almaty',
        'Europe/Kyiv' => 'Europe/Kiev',
        'Pacific/Kanton' => 'Pacific/Enderbury',
    ];

    /** @var ?array{tree: string, zones: list<string>} */
    private static ?array $map = null;

    /** The zone at this spot, under a name this server can calculate with. */
    public static function find(float $latitude, float $longitude): string
    {
        return self::usable(self::lookup($latitude, $longitude));
    }

    public static function usable(string $zone): string
    {
        foreach ([$zone, self::OLDER_NAMES[$zone] ?? $zone] as $name) {
            try {
                return (new DateTimeZone($name))->getName();
            } catch (Throwable) {
                // Not in this server's zone data.
            }
        }

        return 'UTC';
    }

    /**
     * The map is a tree of tiles: 48 by 24 for the world, each split into four where a border runs through it.
     * Two characters are one number in base 56: either the next tile down, or, at the top of the range, a zone.
     */
    public static function lookup(float $latitude, float $longitude): string
    {
        self::$map ??= require resource_path('tz-lookup/data.php');
        ['tree' => $tree, 'zones' => $zones] = self::$map;
        if ($latitude >= 90) {
            return 'Etc/GMT';
        }

        $read = fn (int $at): int => 56 * ord($tree[$at]) + ord($tree[$at + 1]) - 1995;
        // The odd divisors keep 180 degrees inside the last tile. They must stay as they are in the original.
        $x = 48 * (180 + $longitude) / 360.00000000000006;
        $y = 24 * (90 - $latitude) / 180.00000000000003;
        $column = (int) $x;
        $row = (int) $y;
        $value = $read(96 * $row + 2 * $column);
        $tile = -1;
        $firstZone = 56 * 56 - count($zones);
        while ($value < $firstZone) {
            $tile += $value + 1;
            $x = fmod(2 * ($x - $column), 2);
            $y = fmod(2 * ($y - $row), 2);
            $column = (int) $x;
            $row = (int) $y;
            $value = $read(8 * $tile + 4 * $row + 2 * $column + 2304);
        }

        return $zones[$value - $firstZone];
    }
}
