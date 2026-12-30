<?php

declare(strict_types=1);

namespace Tests\Feature\Concerts;

use App\Models\Artist;
use App\Models\Concert;
use App\Models\Report;
use App\Models\User;
use App\Models\Venue;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** The same scene as `__tests__/support/sample-fixture.ts` in the app. */
abstract class ConcertsTestCase extends TestCase
{
    protected const string NOW = '2027-03-14T12:00:00Z';

    /** @var array<string, Concert> */
    protected array $shows = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(self::NOW);
        $artists = [
            'luna' => Artist::query()->create(['name' => 'Łuna Véga', 'genres' => ['pop']]),
            'tide' => Artist::query()->create(['name' => 'Glass Tide', 'genres' => ['rock']]),
        ];
        $venue = fn (string $name, string $city, string $country, string $zone, float $latitude, float $longitude) => Venue::query()->create([
            'name' => $name, 'city' => $city, 'country' => $country, 'time_zone' => $zone, 'latitude' => $latitude, 'longitude' => $longitude,
        ]);
        $dome = $venue('Harbour Dome', 'Osaka', 'JP', 'Asia/Tokyo', 34, 135);
        $park = $venue('Stora Parken', 'Malmö', 'SE', 'Europe/Stockholm', 55, 13);
        $bowl = $venue('Canyon Bowl', 'Los Angeles', 'US', 'America/Los_Angeles', 34, -118);
        // Out of order on purpose.
        foreach ([
            ['festival', $park, '2027-06-04T10:00:00Z', '2027-06-06T22:00:00Z', ['luna', 'tide'], ['title' => 'Été Festival', 'kind' => 'festival']],
            ['osaka', $dome, '2027-04-10T10:00:00Z', '2027-04-10T13:00:00Z', ['luna', 'tide'], []],
            // 20:00 on 1 May in Los Angeles, which is already 2 May in UTC.
            ['angeles', $bowl, '2027-05-02T03:00:00Z', '2027-05-02T07:30:00Z', ['tide'], []],
            ['cancelled', $dome, '2027-04-20T10:00:00Z', '2027-04-20T13:00:00Z', ['luna'], ['status' => 'cancelled']],
            ['postponed', $dome, '2027-07-01T10:00:00Z', '2027-07-01T13:00:00Z', ['luna'], ['status' => 'postponed']],
            ['past', $bowl, '2027-03-01T03:00:00Z', '2027-03-01T06:00:00Z', ['luna'], []],
            ['finished', $bowl, '2027-08-01T03:00:00Z', '2027-08-01T06:00:00Z', ['luna'], ['status' => 'finished']],
        ] as [$key, $place, $starts, $ends, $names, $more]) {
            $concert = Concert::query()->create([
                'venue_id' => $place->id, 'starts_at' => $starts, 'ends_at' => $ends, 'official_url' => 'https://example.com/show', ...$more,
            ]);
            foreach ($names as $i => $name) {
                $concert->artists()->attach($artists[$name]->id, ['position' => $i]);
            }
            $this->shows[$key] = $concert->refresh();
        }
    }

    /** @return list<string> the names of the shows above, or the id of any other concert, in the order of the answer */
    protected function find(array $filter = [], ?User $as = null): array
    {
        $names = array_flip(array_map(fn (Concert $c): string => $c->id, $this->shows));

        return array_map(
            fn (array $c): string => $names[$c['id']] ?? $c['id'],
            $this->api($as, 'GET', '/concerts?'.http_build_query($filter))->assertOk()->json(),
        );
    }

    protected function input(array $more = []): array
    {
        return [
            'artist' => 'Paper Lanterns', 'venue' => 'Blue Hall', 'city' => 'Lisbon', 'country' => 'PT',
            'pin' => ['latitude' => 38.72, 'longitude' => -9.14], 'date' => '2027-05-20', 'time' => ['hour' => 21, 'minute' => 30],
            'officialUrl' => 'https://paperlanterns.example/tour', ...$more,
        ];
    }

    /** The concert by Łuna Véga and Glass Tide, on 10 April at Harbour Dome. */
    protected function osaka(array $more = []): array
    {
        return $this->input([
            'artist' => 'Glass Tide', 'venue' => 'The Dome', 'city' => 'Osaka', 'country' => 'JP',
            'pin' => ['latitude' => 34, 'longitude' => 135], 'date' => '2027-04-10', ...$more,
        ]);
    }

    protected function add(User $as, array $more = []): array
    {
        return $this->send($as, $more)->assertOk()->json('concert');
    }

    protected function send(?User $as, array $more = []): TestResponse
    {
        return $this->api($as, 'POST', '/concerts', $this->input($more));
    }

    protected function change(?User $as, string $id, array $body): TestResponse
    {
        return $this->api($as, 'PUT', "/concerts/{$id}", $body);
    }

    protected function see(string $id, ?User $as = null): array
    {
        return $this->api($as, 'GET', "/concerts/{$id}")->assertOk()->json();
    }

    protected function report(string $concertId, User $by, int $times = 1): void
    {
        for ($i = 0; $i < $times; $i++) {
            Report::query()->create(['reporter_id' => $by->id, 'target_type' => 'concert', 'target_id' => $concertId, 'reason' => 'fake']);
        }
    }
}
