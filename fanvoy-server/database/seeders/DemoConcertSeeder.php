<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Domain\Concerts\LocalTime;
use App\Models\Artist;
use App\Models\Concert;
use App\Models\Venue;
use App\Support\ConcertLock;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;
use Ramsey\Uuid\Uuid;
use RuntimeException;

/**
 * Invented artists, venues and shows, so that phones on a test server have something to join. The same list as
 * `src/services/sample/seed/shows.ts` in the app, without its made-up people, plans and groups. Never for real use.
 *
 * Running it again adds nothing twice. It moves the dates along with today, except where someone already has a plan.
 */
class DemoConcertSeeder extends Seeder
{
    /** Name and genres. */
    private const array ARTISTS = [
        ['The Marzipan Satellites', ['indie pop', 'synth-pop']],
        ['Nimbus Okapi', ['indie rock', 'dream pop']],
        ['Lumi Vantablue', ['pop', 'R&B']],
        ['Teacup Monsoon', ['dream pop', 'indie pop']],
        ['DJ Quillfeather', ['house', 'techno']],
        ['밤하늘 우체국', ['K-pop', 'synth-pop']],
        ['月面ラジオ体操', ['J-rock', 'indie rock']],
        ['Orquesta Farol Verde', ['cumbia', 'jazz']],
        ['Saffron Gearbox', ['funk', 'pop']],
        ['Kestrel & the Umbrellas', ['folk', 'indie rock']],
        ['Glasswing Motorway', ['techno', 'synth-pop']],
        ['Moth Parliament', ['metal', 'folk']],
    ];

    /** Name, city, country, time zone, latitude and longitude. Coordinates are the city's, not a building's. */
    private const array VENUES = [
        ['Lantern Reef Hall', 'Manila', 'PH', 'Asia/Manila', 14.5995, 120.9842],
        ['Tsukibune Hall', 'Tokyo', 'JP', 'Asia/Tokyo', 35.6762, 139.6503],
        ['Dalgureum Arena', 'Seoul', 'KR', 'Asia/Seoul', 37.5665, 126.978],
        ['The Copper Heron', 'London', 'GB', 'Europe/London', 51.5072, -0.1276],
        ['Regenschirmhalle', 'Berlin', 'DE', 'Europe/Berlin', 52.52, 13.405],
        ['Foro Luciérnaga Azul', 'Mexico City', 'MX', 'America/Mexico_City', 19.4326, -99.1332],
        ['Palco Vagalume', 'São Paulo', 'BR', 'America/Sao_Paulo', -23.5505, -46.6333],
        ['Juniper Lantern Yard', 'Toronto', 'CA', 'America/Toronto', 43.6532, -79.3832],
        ['The Old Harbour Grain Store and Open-Air Amphitheatre at Kingfisher Quay', 'Cape Town', 'ZA', 'Africa/Johannesburg', -33.9249, 18.4241],
        ['Saltbush Umbrella Pavilion', 'Melbourne', 'AU', 'Australia/Melbourne', -37.8136, 144.9631],
    ];

    /** Days from today, the numbers (from 1) of the venue and the artists above, and clock times at the venue. */
    private const array SHOWS = [
        ['inDays' => 5, 'venue' => 4, 'artists' => [1], 'from' => '19:30', 'to' => '22:30'],
        ['inDays' => 12, 'venue' => 2, 'artists' => [7], 'from' => '18:30', 'to' => '21:00'],
        ['inDays' => 19, 'venue' => 8, 'artists' => [10], 'from' => '20:00', 'to' => '23:00'],
        ['inDays' => 26, 'venue' => 5, 'artists' => [5, 11], 'from' => '20:30', 'to' => '23:45'],
        ['inDays' => 33, 'venue' => 3, 'artists' => [6], 'from' => '19:00', 'to' => '21:30'],
        ['inDays' => 40, 'venue' => 1, 'artists' => [2, 4], 'from' => '20:00', 'to' => '23:00'],
        ['inDays' => 48, 'venue' => 7, 'artists' => [8], 'from' => '20:30', 'to' => '23:30'],
        ['inDays' => 55, 'venue' => 4, 'artists' => [3], 'from' => '19:00', 'to' => '22:00', 'status' => 'cancelled'],
        ['inDays' => 63, 'venue' => 6, 'artists' => [9], 'from' => '20:30', 'to' => '23:30'],
        ['inDays' => 72, 'venue' => 10, 'artists' => [12], 'from' => '19:30', 'to' => '22:30', 'status' => 'postponed'],
        ['inDays' => 80, 'venue' => 9, 'artists' => [1, 3, 9, 12], 'from' => '17:00', 'to' => '23:00', 'festival' => ['title' => 'The Kingfisher Quay International Festival of Quietly Enormous Songs and Very Loud Umbrellas', 'days' => 3]],
        ['inDays' => 92, 'venue' => 2, 'artists' => [2], 'from' => '18:30', 'to' => '21:00'],
        ['inDays' => 104, 'venue' => 3, 'artists' => [4, 7], 'from' => '19:00', 'to' => '22:00'],
        ['inDays' => 115, 'venue' => 5, 'artists' => [5, 8, 11], 'from' => '17:00', 'to' => '23:30', 'festival' => ['title' => 'Umbrella Weekender', 'days' => 2]],
        ['inDays' => 127, 'venue' => 8, 'artists' => [10, 12], 'from' => '19:30', 'to' => '22:45'],
        ['inDays' => 140, 'venue' => 10, 'artists' => [1], 'from' => '19:30', 'to' => '22:30', 'unchecked' => true],
        ['inDays' => 154, 'venue' => 1, 'artists' => [6], 'from' => '19:00', 'to' => '21:30'],
        ['inDays' => 168, 'venue' => 6, 'artists' => [11], 'from' => '21:00', 'to' => '23:45'],
        ['inDays' => 200, 'venue' => 7, 'artists' => [3, 9], 'from' => '20:00', 'to' => '23:00'],
        ['inDays' => -21, 'venue' => 4, 'artists' => [10], 'from' => '19:30', 'to' => '22:30', 'status' => 'finished'],
    ];

    public function run(): void
    {
        if (app()->isProduction()) {
            throw new RuntimeException('Demo concerts are never for a real server.');
        }

        $artists = array_map(fn (array $a): string => $this->artist(...$a), self::ARTISTS);
        $venues = [];
        foreach (self::VENUES as $i => [$name, $city, $country, $zone, $latitude, $longitude]) {
            $venues[] = Venue::query()->updateOrCreate(['id' => self::id('venue', $i)], [
                'name' => $name, 'city' => $city, 'country' => $country, 'time_zone' => $zone, 'latitude' => $latitude, 'longitude' => $longitude,
            ]);
        }
        foreach (self::SHOWS as $i => $show) {
            $id = self::id('concert', $i);
            ConcertLock::run($id, fn () => $this->show($id, $i, $show, $venues[$show['venue'] - 1], $artists));
        }
    }

    /** @param  array<string>  $genres */
    private function artist(string $name, array $genres): string
    {
        return Artist::query()->firstOrCreate(['name_plain' => Artist::key($name)], ['name' => $name, 'genres' => $genres])->id;
    }

    /**
     * @param  array<string, mixed>  $show
     * @param  array<string>  $artists
     */
    private function show(string $id, int $index, array $show, Venue $venue, array $artists): void
    {
        $concert = Concert::query()->firstOrNew(['id' => $id]);
        if ($concert->exists && ($concert->plans()->exists() || $concert->groups()->exists())) {
            return;
        }
        $first = now()->addDays($show['inDays']);
        $at = function (Carbon $day, string $time) use ($venue): Carbon {
            [$hour, $minute] = explode(':', $time);

            return LocalTime::toUtc($day->format('Y-m-d'), (int) $hour, (int) $minute, $venue->time_zone);
        };
        $concert->fill([
            'title' => $show['festival']['title'] ?? null, 'venue_id' => $venue->id,
            'starts_at' => $at($first, $show['from']),
            'ends_at' => $at($first->copy()->addDays(($show['festival']['days'] ?? 1) - 1), $show['to']),
            'status' => $show['status'] ?? 'scheduled', 'kind' => isset($show['festival']) ? 'festival' : 'single',
            'official_url' => sprintf('https://example.com/concerts/concert-%02d', $index + 1), 'checked' => ! isset($show['unchecked']),
        ])->save();
        $concert->artists()->sync(array_combine(
            array_map(fn (int $n): string => $artists[$n - 1], $show['artists']),
            array_map(fn (int $position): array => ['position' => $position], array_keys($show['artists'])),
        ));
    }

    /** Always the same id for the same row, so that running again finds it. */
    private static function id(string $kind, int $index): string
    {
        return Uuid::uuid5(Uuid::NAMESPACE_URL, sprintf('https://example.com/fanvoy-demo/%s-%02d', $kind, $index + 1))->toString();
    }
}
