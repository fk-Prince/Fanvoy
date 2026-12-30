<?php

declare(strict_types=1);

namespace Tests\Feature\Concerts;

use App\Domain\Concerts\Search;
use App\Models\Concert;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;

class SearchTest extends ConcertsTestCase
{
    public function test_guests_see_shows_by_start_with_cancelled_and_postponed_but_without_past_ones(): void
    {
        $this->assertSame(['osaka', 'cancelled', 'angeles', 'festival', 'postponed'], $this->find());
        $this->assertSame($this->find(), $this->find([], User::factory()->create()));
        $this->assertSame($this->find(), $this->find(['query' => '', 'placeType' => '', 'placeValue' => '', 'from' => '', 'to' => '', 'kind' => '']));
    }

    #[DataProvider('words')]
    public function test_it_finds_by(string $query, array $expected): void
    {
        $this->assertSame($expected, $this->find(['query' => $query]));
    }

    public static function words(): array
    {
        return [
            'artist without accents' => ['luna vega', ['osaka', 'cancelled', 'festival', 'postponed']],
            'other case' => ['GLASS', ['osaka', 'angeles', 'festival']],
            'accents typed for plain text' => ['gláss tidé', ['osaka', 'angeles', 'festival']],
            'festival title' => ['ete', ['festival']],
            'venue' => ['canyon', ['angeles']],
            'city' => ['malmo', ['festival']],
            'words from different fields' => ['  tide   osaka ', ['osaka']],
            'one word that does not match' => ['tide paris', []],
            'the word between two artists' => ['and', ['osaka']],
            'signs that mean something in SQL' => ['%', []],
        ];
    }

    public function test_it_filters_by_city_country_and_kind(): void
    {
        $this->assertSame(['festival'], $this->find(['placeType' => 'city', 'placeValue' => 'Malmö']));
        $this->assertSame(['festival'], $this->find(['placeType' => 'city', 'placeValue' => 'malmo']));
        $this->assertSame([], $this->find(['placeType' => 'city', 'placeValue' => 'Malm']));
        $this->assertSame(['angeles'], $this->find(['placeType' => 'country', 'placeValue' => 'US']));
        $this->assertSame(['angeles'], $this->find(['placeType' => 'country', 'placeValue' => 'us']));
        $this->assertSame([], $this->find(['placeType' => 'country', 'placeValue' => 'Japan']));
        $this->assertSame(['festival'], $this->find(['kind' => 'festival']));
        $this->assertSame(['osaka', 'angeles'], $this->find(['kind' => 'single', 'query' => 'tide']));
    }

    public function test_dates_are_those_at_the_venue(): void
    {
        $on = fn (?string $from, ?string $to): array => $this->find(array_filter(['from' => $from, 'to' => $to]));
        $this->assertSame(['angeles'], $on('2027-05-01', '2027-05-01'));
        $this->assertSame([], $on('2027-05-02', '2027-05-02'));
        // Both ends count, and either can be left open.
        $this->assertSame(['osaka', 'cancelled'], $on('2027-04-10', '2027-04-20'));
        $this->assertSame(['festival', 'postponed'], $on('2027-05-03', null));
        $this->assertSame(['osaka'], $on(null, '2027-04-10'));
        $this->assertSame([], $on('2027-06-06', '2027-05-01'));
        $this->assertCount(5, $on('0001-01-01', '9999-12-31'));
    }

    public function test_a_festival_is_on_each_of_its_days_but_not_the_one_it_ends_at_midnight(): void
    {
        foreach (['2027-06-04', '2027-06-05', '2027-06-06'] as $day) {
            $this->assertSame(['festival'], $this->find(['from' => $day, 'to' => $day]));
        }
        foreach (['2027-06-03', '2027-06-07'] as $day) {
            $this->assertSame([], $this->find(['from' => $day, 'to' => $day]));
        }
    }

    public function test_a_festival_stays_until_it_ends(): void
    {
        $this->travelTo('2027-06-05T12:00:00Z');
        $this->assertSame(['festival', 'postponed'], $this->find());
        $this->travelTo('2027-06-06T21:59:59.999Z');
        $this->assertSame(['festival', 'postponed'], $this->find());
        $this->travelTo('2027-06-06T22:00:00Z');
        $this->assertSame(['postponed'], $this->find());
    }

    public function test_places_come_from_upcoming_concerts_only(): void
    {
        $places = fn (): array => $this->api(null, 'GET', '/concerts/places')->assertOk()->json();
        $this->assertSame(['cities' => ['Los Angeles', 'Malmö', 'Osaka'], 'countries' => ['JP', 'SE', 'US']], $places());
        $this->shows['festival']->venue->update(['city' => 'Älmhult']);
        $this->assertSame(['Älmhult', 'Los Angeles', 'Osaka'], $places()['cities']);
        $this->shows['festival']->update(['removed_at' => now()]);
        $this->assertSame(['cities' => ['Los Angeles', 'Osaka'], 'countries' => ['JP', 'US']], $places());
        $this->travelTo('2030-01-01T00:00:00Z');
        $this->assertSame(['cities' => [], 'countries' => []], $places());
    }

    #[DataProvider('badFilters')]
    public function test_it_refuses(array $filter): void
    {
        $this->assertCode('invalid', $this->api(null, 'GET', '/concerts?'.http_build_query($filter)));
    }

    public static function badFilters(): array
    {
        return [
            'a date that does not exist' => [['from' => '2027-02-30']], 'a time' => [['to' => '2027-02-03T10:00:00Z']],
            'another kind' => [['kind' => 'opera']], 'another place type' => [['placeType' => 'street', 'placeValue' => 'x']],
            'half a place' => [['placeType' => 'city']], 'the other half' => [['placeValue' => 'Osaka']],
            'a list' => [['query' => ['a']]], 'a list of dates' => [['from' => ['2027-01-01']]], 'a very long text' => [['query' => str_repeat('a', 201)]],
        ];
    }

    public function test_strange_bytes_are_no_failure(): void
    {
        foreach (['query=%FF%00', 'placeType=city&placeValue=%FF%00', 'placeType=country&placeValue=%00%FF', 'from=%00'] as $query) {
            $this->assertContains($this->api(null, 'GET', "/concerts?{$query}")->status(), [200, 422], $query);
        }
    }

    public function test_the_view_has_a_name_and_says_whether_joining_is_possible(): void
    {
        $this->assertSame('Été Festival', $this->see($this->shows['festival']->id)['name']);
        $this->assertSame('Łuna Véga and Glass Tide', $this->see($this->shows['osaka']->id)['name']);
        $this->assertSame('Glass Tide', $this->see($this->shows['angeles']->id)['name']);
        foreach (['osaka' => null, 'postponed' => null, 'cancelled' => 'cancelled', 'past' => 'past', 'finished' => 'past'] as $show => $reason) {
            $this->assertSame($reason === null ? ['ok' => true] : ['ok' => false, 'reason' => $reason], $this->see($this->shows[$show]->id)['joinable']);
        }
    }

    public function test_an_unknown_concert_is_not_found(): void
    {
        foreach (['nothing', '018f0000-0000-7000-8000-000000000000', '%27%20or%201=1'] as $id) {
            $this->assertCode('not_found', $this->api(null, 'GET', "/concerts/{$id}")->assertStatus(404));
        }
    }

    public function test_a_removed_concert_leaves_the_lists_but_still_answers(): void
    {
        $concert = $this->shows['osaka'];
        $concert->update(['removed_at' => now()]);
        $this->assertNotContains('osaka', $this->find());
        $view = $this->see($concert->id);
        $this->assertSame('cancelled', $view['status']);
        $this->assertSame(['ok' => false, 'reason' => 'cancelled'], $view['joinable']);
    }

    public function test_a_wrong_or_suspended_token_counts_as_a_guest(): void
    {
        $me = User::factory()->create();
        $id = $this->add($me)['id'];
        $this->assertSame('editable', $this->see($id, $me)['addedByMe']);
        $this->assertSame('editable', collect($this->api($me, 'GET', '/concerts')->json())->firstWhere('id', $id)['addedByMe']);
        foreach (['nonsense', '1|nonsense', '99999999999999999999|nonsense', '|', 'Zm9v|bar'] as $token) {
            $this->app['auth']->forgetGuards();
            $this->json('GET', "/api/v1/concerts/{$id}", [], ['Authorization' => "Bearer {$token}"])->assertOk()->assertJsonPath('addedByMe', null);
        }
        $this->assertNull($this->see($id, User::factory()->create())['addedByMe']);
        $me->update(['suspended_at' => now()]);
        $this->assertNull($this->see($id, $me)['addedByMe']);
        $this->api($me, 'GET', '/concerts')->assertOk();
    }

    public function test_a_long_list_is_cut_and_needs_no_more_questions_than_a_short_one(): void
    {
        $me = User::factory()->create();
        $count = function () use ($me): int {
            $this->api($me, 'GET', '/concerts')->assertOk();
            DB::enableQueryLog();
            DB::flushQueryLog();
            Search::places();
            $views = $this->api($me, 'GET', '/concerts')->assertOk()->json();
            $queries = count(DB::getQueryLog());
            DB::disableQueryLog();
            $this->assertLessThanOrEqual(Search::MAXIMUM, count($views));

            return $queries;
        };
        $this->concert(['added_by' => $me->id, 'checked' => false]);
        $few = $count();
        $venue = $this->shows['osaka']->venue_id;
        Concert::query()->insert(array_map(fn (int $i): array => [
            'id' => sprintf('018f0000-0000-7000-8000-%012d', $i), 'title' => "Show {$i}", 'venue_id' => $venue, 'starts_at' => '2027-09-01T10:00:00Z',
            'ends_at' => '2027-09-01T13:00:00Z', 'official_url' => 'https://example.com/show', 'added_by' => $me->id, 'checked' => false,
            'created_at' => now(), 'updated_at' => now(),
        ], range(1, 320)));
        $this->assertSame($few, $count());
        $this->assertCount(Search::MAXIMUM, $this->find());
        // Words are looked for in all of them, not only in the first ones.
        $this->assertSame(['018f0000-0000-7000-8000-000000000320'], $this->find(['query' => 'show 320']));
    }

    public function test_a_search_reads_on_behind_the_last_row_and_misses_none(): void
    {
        $venue = $this->shows['osaka']->venue_id;
        // Many at the same moment, so that the pages end in the middle of them.
        foreach (array_chunk(range(1, 2300), 500) as $some) {
            Concert::query()->insert(array_map(fn (int $i): array => [
                'id' => sprintf('018f0000-0000-7000-8000-%012d', $i), 'title' => $i % 1100 === 0 ? 'Needle' : 'Hay', 'venue_id' => $venue,
                'starts_at' => '2027-09-01T10:00:00Z', 'ends_at' => '2027-09-01T13:00:00Z', 'official_url' => 'https://example.com/show',
                'created_at' => now(), 'updated_at' => now(),
            ], $some));
        }
        DB::enableQueryLog();
        $found = $this->find(['query' => 'needle']);
        $this->assertSame(['018f0000-0000-7000-8000-000000001100', '018f0000-0000-7000-8000-000000002200'], $found);
        // With an offset the database goes through all earlier rows again for each page.
        $this->assertStringNotContainsString(' offset ', implode("\n", array_column(DB::getQueryLog(), 'query')));
    }
}
