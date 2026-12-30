<?php

declare(strict_types=1);

namespace Tests;

use App\Domain\Groups\GroupRules;
use App\Models\Artist;
use App\Models\Block;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Plan;
use App\Models\User;
use App\Models\Venue;
use App\Support\Iso;
use Illuminate\Foundation\Testing\LazilyRefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\ParallelTesting;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;

/** Small helpers to set a scene. They write rows directly; the endpoints under test must do their own checks. */
abstract class TestCase extends BaseTestCase
{
    use LazilyRefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // No test may reach the internet.
        Http::preventStrayRequests();
        // Nor the real photos: the cleanup deletes every file that the database, here the one for tests, does not name.
        // A folder for each database, because `fake` empties it and tests may run on several databases at once.
        ParallelTesting::resolveTokenUsing(fn (): string => (string) config('database.connections.pgsql.database'));
        Storage::fake('local');
        // Off in phpunit.xml. Also faked, because a test may switch it on.
        Storage::fake('supabase');
    }

    /** Calls the API as this person, or as a guest with null. */
    protected function api(?User $as, string $method, string $path, array $body = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $headers = $as === null ? [] : ['Authorization' => 'Bearer '.$as->createToken('test')->plainTextToken];

        return $this->withoutToken()->json($method, '/api/v1'.$path, $body, $headers);
    }

    protected function assertCode(string $code, TestResponse $response): void
    {
        $response->assertExactJson(['error' => ['code' => $code]]);
    }

    protected function concert(array $fields = [], string $artist = 'The Paper Comets', array $venue = []): Concert
    {
        $place = Venue::query()->create([
            'name' => 'Harbor Hall', 'city' => 'Lisbon', 'country' => 'PT', 'time_zone' => 'Europe/Lisbon',
            'latitude' => 38.7223, 'longitude' => -9.1393, ...$venue,
        ]);
        $concert = Concert::query()->create([
            'venue_id' => $place->id, 'starts_at' => now()->addDays(30), 'ends_at' => now()->addDays(30)->addHours(3),
            'official_url' => 'https://example.com/show', ...$fields,
        ]);
        $act = Artist::query()->firstWhere('name_plain', Artist::key($artist)) ?? Artist::query()->create(['name' => $artist, 'genres' => ['indie']]);
        $concert->artists()->attach($act->id, ['position' => 0]);

        return $concert->refresh();
    }

    protected function plan(User $user, Concert $concert, array $fields = []): Plan
    {
        return Plan::query()->create([
            'user_id' => $user->id, 'concert_id' => $concert->id, 'ticket_status' => 'have', 'origin_city' => 'Lisbon',
            'origin_country' => 'PT', 'arrival_date' => Iso::date($concert->starts_at), 'departure_date' => Iso::date($concert->starts_at->copy()->addDay()),
            'needs' => ['company'], 'age_min' => 18, 'age_max' => 99, ...$fields,
        ]);
    }

    /** A group with its organizer and other members. Everyone gets a plan if they have none. */
    protected function group(Concert $concert, User $organizer, array $members = [], array $fields = []): Group
    {
        $size = $fields['maximum_members'] ?? 6;
        $group = Group::query()->create([
            'concert_id' => $concert->id, 'name' => 'Front row friends', 'organizer_id' => $organizer->id,
            'maximum_members' => $size, 'status' => GroupRules::statusFor(1 + count($members), $size), ...$fields,
        ]);
        foreach ([$organizer, ...$members] as $i => $person) {
            $this->membership($group, $person, 'member', now()->subMinutes(60 - $i));
        }

        return $group->refresh();
    }

    protected function membership(Group $group, User $user, string $status = 'member', ?\DateTimeInterface $at = null): Membership
    {
        Plan::query()->where('user_id', $user->id)->where('concert_id', $group->concert_id)->exists() || $this->plan($user, $group->concert);

        return Membership::query()->create([
            'group_id' => $group->id, 'user_id' => $user->id, 'concert_id' => $group->concert_id, 'status' => $status,
            'history' => [['status' => $status, 'at' => Iso::instant($at ?? now())]],
        ]);
    }

    protected function block(User $blocker, User $blocked): Block
    {
        return Block::query()->create(['blocker_id' => $blocker->id, 'blocked_id' => $blocked->id]);
    }
}
