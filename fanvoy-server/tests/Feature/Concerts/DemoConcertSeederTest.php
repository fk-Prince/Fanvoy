<?php

declare(strict_types=1);

namespace Tests\Feature\Concerts;

use App\Models\Artist;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Plan;
use App\Models\User;
use App\Models\Venue;
use App\Support\Iso;
use Database\Seeders\DatabaseSeeder;
use RuntimeException;
use Tests\TestCase;

class DemoConcertSeederTest extends TestCase
{
    public function test_it_fills_in_shows_but_no_people_and_can_run_again(): void
    {
        $this->travelTo('2027-03-14T12:00:00Z');
        $this->seed(DatabaseSeeder::class);
        $this->assertSame([20, 10, 12, 0, 0, 0], [
            Concert::query()->count(), Venue::query()->count(), Artist::query()->count(), User::query()->count(), Plan::query()->count(), Group::query()->count(),
        ]);
        $shows = $this->api(null, 'GET', '/concerts')->assertOk()->json();
        $this->assertCount(19, $shows);
        $this->assertSame(['The Marzipan Satellites', '2027-03-19T19:30:00.000Z', 'London'], [$shows[0]['name'], $shows[0]['startsAt'], $shows[0]['venue']['city']]);
        $this->assertCount(1, array_filter($shows, fn (array $s): bool => $s['unchecked']));

        // Someone is going to the first one, so its date stays.
        $first = Concert::query()->findOrFail($shows[0]['id']);
        $this->plan(User::factory()->create(), $first);
        $this->travelTo('2027-03-16T12:00:00Z');
        $this->seed(DatabaseSeeder::class);
        $this->assertSame([20, 10, 12], [Concert::query()->count(), Venue::query()->count(), Artist::query()->count()]);
        $this->assertSame('2027-03-19T19:30:00.000Z', Iso::instant($first->refresh()->starts_at));
        $this->assertSame('2027-03-28T09:30:00.000Z', Iso::instant(Concert::query()->findOrFail($shows[1]['id'])->starts_at));
    }

    public function test_it_refuses_to_run_on_a_real_server(): void
    {
        $this->app['env'] = 'production';
        try {
            (new DatabaseSeeder)->setContainer($this->app)->run();
            $this->fail('It ran.');
        } catch (RuntimeException) {
            $this->assertSame(0, Concert::query()->count());
        }
    }
}
