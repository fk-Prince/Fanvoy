<?php

declare(strict_types=1);

namespace Tests\Feature\Plans;

use App\Events\Changed;
use App\Models\Concert;
use App\Models\MeetingPoint;
use App\Models\Plan;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** Ported from `plans-service.test.ts`, with the cases that only a server has. */
class PlansApiTest extends TestCase
{
    private User $me;

    private Concert $show;

    protected function setUp(): void
    {
        parent::setUp();
        $this->me = User::factory()->create();
        $this->show = $this->concert();
    }

    /** @return array<string, mixed> */
    private static function input(array $more = []): array
    {
        return [
            'ticketStatus' => 'have', 'ticketSection' => 'Floor', 'originCity' => 'Kyoto', 'originCountry' => 'JP',
            'arrivalDate' => '2027-04-09', 'departureDate' => '2027-04-11', 'budget' => ['minor' => 50_000, 'currency' => 'JPY'],
            'needs' => ['company'], 'room' => null, 'ageRange' => ['min' => 25, 'max' => 44], ...$more,
        ];
    }

    private function save(array $more = [], ?Concert $concert = null)
    {
        return $this->api($this->me, 'PUT', '/concerts/'.($concert ?? $this->show)->id.'/plan', self::input($more));
    }

    private function mine(?Concert $concert = null): string
    {
        return $this->api($this->me, 'GET', '/concerts/'.($concert ?? $this->show)->id.'/plan')->assertOk()->getContent();
    }

    public function test_every_endpoint_needs_an_account_and_a_profile(): void
    {
        $new = User::factory()->withoutProfile()->create();
        $suspended = User::factory()->create(['suspended_at' => now()]);
        foreach ([['GET', "/concerts/{$this->show->id}/plan"], ['PUT', "/concerts/{$this->show->id}/plan"], ['DELETE', "/concerts/{$this->show->id}/plan"], ['GET', '/trips']] as [$method, $path]) {
            $this->assertCode('not_signed_in', $this->api(null, $method, $path));
            $this->assertCode('profile_required', $this->api($new, $method, $path));
            $this->assertCode('account_suspended', $this->api($suspended, $method, $path));
        }
    }

    public function test_stores_and_returns_the_plan(): void
    {
        $this->assertSame('null', $this->mine());
        $plan = $this->save(['needs' => ['room', 'ride', 'room'], 'room' => ['type' => 'own_bed', 'gender' => 'same_only']])->assertOk()->json();
        $expected = self::input(['needs' => ['room', 'ride'], 'room' => ['type' => 'own_bed', 'gender' => 'same_only']]);
        $this->assertSame($expected, array_intersect_key($plan, $expected));
        $this->assertSame([$this->me->id, $this->show->id, 'active'], [$plan['userId'], $plan['concertId'], $plan['status']]);
        $this->assertEqualsCanonicalizing([...array_keys($expected), 'id', 'userId', 'concertId', 'status', 'createdAt', 'updatedAt'], array_keys($plan));
        $this->assertEquals($plan, json_decode($this->mine(), true));
    }

    public function test_updates_the_one_plan_for_a_concert(): void
    {
        $first = $this->save()->json();
        $this->travel(5)->minutes();
        $second = $this->save(['originCity' => " Nara\u{0000} ", 'ticketSection' => '  ', 'originCountry' => null, 'budget' => null])->assertOk()->json();
        $this->assertSame([$first['id'], $first['createdAt'], 'Nara', null, null, null], [$second['id'], $second['createdAt'], $second['originCity'], $second['ticketSection'], $second['originCountry'], $second['budget']]);
        $this->assertGreaterThan($first['updatedAt'], $second['updatedAt']);
        $this->assertSame(1, Plan::query()->count());
    }

    /** @return array<string, array{array<string, mixed>}> */
    public static function badPlans(): array
    {
        $room = ['type' => 'own_room', 'gender' => 'any'];

        return [
            'leaving before arriving' => [['departureDate' => '2027-04-08']],
            'a day that does not exist' => [['departureDate' => '2027-04-31']],
            'a date with a time' => [['departureDate' => '2027-04-11T00:00:00Z']],
            'the year zero' => [['arrivalDate' => '0000-01-01']],
            'no date' => [['arrivalDate' => null]],
            'a reversed age range' => [['ageRange' => ['min' => 40, 'max' => 29]]],
            'fewer than ten ages' => [['ageRange' => ['min' => 30, 'max' => 34]]],
            'youngest age between steps' => [['ageRange' => ['min' => 26, 'max' => 44]]],
            'oldest age between steps' => [['ageRange' => ['min' => 25, 'max' => 45]]],
            'an age range below 18' => [['ageRange' => ['min' => 16, 'max' => 29]]],
            'an age range above 99' => [['ageRange' => ['min' => 18, 'max' => 100]]],
            'ages as text' => [['ageRange' => ['min' => '18', 'max' => '29']]],
            'no age range' => [['ageRange' => null]],
            'a room need without choices' => [['needs' => ['room']]],
            'room choices without the need' => [['room' => $room]],
            'half a room choice' => [['needs' => ['room'], 'room' => ['type' => 'own_room']]],
            'an unknown room' => [['needs' => ['room'], 'room' => [...$room, 'type' => 'castle']]],
            'no needs' => [['needs' => []]],
            'an unknown need' => [['needs' => ['company', 'money']]],
            'needs that are not a list' => [['needs' => ['a' => 'company']]],
            'needs inside needs' => [['needs' => [['company']]]],
            'no origin' => [['originCity' => ' ']],
            'an invisible origin' => [['originCity' => "\u{200B}"]],
            'a long origin' => [['originCity' => str_repeat('x', 81)]],
            'a long section' => [['ticketSection' => str_repeat('x', 41)]],
            'a section that is not text' => [['ticketSection' => 12]],
            'an unknown ticket status' => [['ticketStatus' => 'stolen']],
            'a country name' => [['originCountry' => 'Japan']],
            'part of a minor unit' => [['budget' => ['minor' => 10.5, 'currency' => 'EUR']]],
            'a negative budget' => [['budget' => ['minor' => -1, 'currency' => 'EUR']]],
            'a budget beyond exact numbers' => [['budget' => ['minor' => 9_007_199_254_740_992, 'currency' => 'EUR']]],
            'a budget without currency' => [['budget' => ['minor' => 10]]],
            'an empty budget' => [['budget' => []]],
            'a currency that does not exist' => [['budget' => ['minor' => 10, 'currency' => 'ZZZ']]],
            'a currency in small letters' => [['budget' => ['minor' => 10, 'currency' => 'eur']]],
        ];
    }

    #[DataProvider('badPlans')]
    public function test_refuses(array $more): void
    {
        $this->assertCode('invalid', $this->save($more)->assertStatus(422));
        $this->assertSame(0, Plan::query()->count());
    }

    public function test_refuses_a_plan_with_something_left_out(): void
    {
        foreach (array_keys(self::input()) as $name) {
            $this->assertCode('invalid', $this->api($this->me, 'PUT', "/concerts/{$this->show->id}/plan", array_diff_key(self::input(), [$name => 1])));
        }
    }

    public function test_allows_a_postponed_concert_but_not_a_cancelled_past_removed_or_unknown_one(): void
    {
        $this->save([], $this->concert(['status' => 'postponed']))->assertOk();
        foreach ([['status' => 'cancelled'], ['status' => 'finished'], ['removed_at' => now()], ['starts_at' => now()->subDays(2), 'ends_at' => now()->subDay()]] as $closed) {
            $this->assertCode('concert_closed', $this->save([], $this->concert($closed))->assertStatus(409));
        }
        foreach ([(string) Str::uuid(), 'nothing'] as $id) {
            $this->assertCode('not_found', $this->api($this->me, 'PUT', "/concerts/{$id}/plan", self::input()));
            $this->assertCode('plan_required', $this->api($this->me, 'DELETE', "/concerts/{$id}/plan"));
            $this->assertSame('null', $this->api($this->me, 'GET', "/concerts/{$id}/plan")->assertOk()->getContent());
        }
    }

    public function test_withdrawing_ends_the_membership_and_requests_for_that_concert_only(): void
    {
        [$maya, $leo, $ines] = User::factory()->count(3)->create();
        $festival = $this->concert(['starts_at' => now()->addDays(60), 'ends_at' => now()->addDays(62)]);
        $this->save()->assertOk();
        $this->save([], $festival)->assertOk();
        $group = $this->group($this->show, $this->me, [$maya]);
        $asked = $this->membership($this->group($this->show, $leo), $this->me, 'requested');
        $other = $this->membership($this->group($festival, $ines), $this->me, 'requested');
        Event::fake([Changed::class]);
        $this->api($this->me, 'DELETE', "/concerts/{$this->show->id}/plan")->assertNoContent();

        $this->assertSame('null', $this->mine());
        $this->assertSame('left', $group->memberships()->where('user_id', $this->me->id)->value('status'));
        $this->assertSame(['left', 'requested'], [$asked->refresh()->status, $other->refresh()->status]);
        $this->assertSame([$maya->id, 'forming'], [$group->refresh()->organizer_id, $group->status]);
        $this->assertSame([$festival->id], array_column(array_column($this->api($this->me, 'GET', '/trips')->json(), 'concert'), 'id'));
        $told = Event::dispatched(Changed::class)->flatMap(fn (array $e): array => $e[0]->userIds)->unique()->values()->all();
        $this->assertEqualsCanonicalizing([$this->me->id, $maya->id, $leo->id], $told);
        $this->assertCode('plan_required', $this->api($this->me, 'DELETE', "/concerts/{$this->show->id}/plan"));
    }

    public function test_withdrawing_can_be_undone_without_a_second_plan(): void
    {
        $id = $this->save()->json('id');
        $this->api($this->me, 'DELETE', "/concerts/{$this->show->id}/plan")->assertNoContent();
        $this->save()->assertOk()->assertJson(['id' => $id, 'status' => 'active']);
        $this->assertSame(1, Plan::query()->count());
    }

    public function test_trips_are_sorted_and_show_the_group_and_open_requests(): void
    {
        [$maya, $ines, $blocked] = User::factory()->count(3)->create();
        $festival = $this->concert(['starts_at' => now()->addDays(60), 'ends_at' => now()->addDays(62)]);
        $this->plan($this->me, $festival);
        $this->plan($this->me, $this->show);
        $group = $this->group($this->show, $maya, [$this->me]);
        $asked = $this->group($festival, $ines);
        $this->membership($asked, $this->me, 'requested');
        $this->membership($this->group($festival, $blocked), $this->me, 'requested');
        $this->block($blocked, $this->me);

        $trips = $this->api($this->me, 'GET', '/trips')->assertOk()->json();
        $this->assertCount(2, $trips);
        $this->assertSame([$this->show->id, $group->id, 'member', []], [$trips[0]['concert']['id'], $trips[0]['group']['id'], $trips[0]['group']['viewer']['kind'], $trips[0]['openRequests']]);
        $this->assertSame([$festival->id, null, [$asked->id]], [$trips[1]['concert']['id'], $trips[1]['group'], array_column($trips[1]['openRequests'], 'id')]);
        $this->assertSame('requested', $trips[1]['openRequests'][0]['viewer']['kind']);
        $this->assertSame($this->me->id, $trips[1]['plan']['userId']);
    }

    public function test_trips_without_groups_take_the_same_few_questions_to_the_database(): void
    {
        $count = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->api($this->me, 'GET', '/trips')->assertOk();

            return count(DB::getQueryLog());
        };
        $this->plan($this->me, $this->show);
        $one = $count();
        foreach (range(1, 4) as $ignored) {
            $this->plan($this->me, $this->concert());
        }
        $this->assertSame($one, $count());
    }

    public function test_a_concert_cancelled_later_stays_until_the_person_withdraws(): void
    {
        $this->save()->assertOk();
        $this->show->update(['status' => 'cancelled']);
        $this->api($this->me, 'GET', '/trips')->assertOk()->assertJsonPath('0.concert.joinable', ['ok' => false, 'reason' => 'cancelled']);
        $this->api($this->me, 'DELETE', "/concerts/{$this->show->id}/plan")->assertNoContent();
        $this->api($this->me, 'GET', '/trips')->assertOk()->assertExactJson([]);
    }

    public function test_never_shows_or_changes_other_peoples_plans(): void
    {
        $theirs = $this->plan(User::factory()->create(), $this->show, ['origin_city' => 'Porto']);
        $this->assertSame('null', $this->mine());
        $this->api($this->me, 'GET', '/trips')->assertExactJson([]);
        $this->assertCode('plan_required', $this->api($this->me, 'DELETE', "/concerts/{$this->show->id}/plan"));
        $this->save(['userId' => $theirs->user_id, 'id' => $theirs->id])->assertOk()->assertJson(['userId' => $this->me->id]);
        $this->assertSame(['Porto', 'active'], [$theirs->refresh()->origin_city, $theirs->status]);
    }

    public function test_thirty_plans_for_coming_concerts(): void
    {
        config(['fanvoy.plans.maximum_coming' => 3]);
        $this->plan($this->me, $this->show);
        $this->plan($this->me, $this->concert());
        $third = $this->concert();
        $this->plan($this->me, $third);
        // None of these take a place.
        foreach ([['status' => 'cancelled'], ['status' => 'finished'], ['removed_at' => now()], ['starts_at' => now()->subDays(3), 'ends_at' => now()->subDays(2)]] as $over) {
            $this->plan($this->me, $this->concert($over));
        }
        $this->plan(User::factory()->create(), $this->show);
        $fourth = $this->concert();
        $this->assertCode('too_many_plans', $this->save([], $fourth)->assertStatus(409));
        $this->assertSame('null', $this->mine($fourth));
        $this->save(['originCity' => 'Porto'])->assertOk();
        $this->api($this->me, 'DELETE', "/concerts/{$third->id}/plan")->assertNoContent();
        $this->save([], $fourth)->assertOk();
        // Taking a withdrawn plan up again needs a place too.
        $this->assertCode('too_many_plans', $this->save([], $third));
        $this->assertSame(30, (require config_path('fanvoy.php'))['plans']['maximum_coming']);
    }

    public function test_trips_with_groups_and_requests_take_the_same_few_questions_too(): void
    {
        $count = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->api($this->me, 'GET', '/trips')->assertOk();

            return count(DB::getQueryLog());
        };
        $join = function (): void {
            [$a, $b] = User::factory()->count(2)->create()->all();
            $concert = $this->concert();
            $mine = $this->group($concert, $a, [$this->me]);
            MeetingPoint::query()->create(['group_id' => $mine->id, 'set_by' => $a->id, 'place' => 'Gate 3', 'at' => now()]);
            $asked = $this->concert();
            $this->membership($this->group($asked, $b), $this->me, 'requested');
        };
        $this->block($this->me, User::factory()->create());
        $join();
        $one = $count();
        foreach (range(1, 4) as $ignored) {
            $join();
        }
        $this->assertSame($one, $count());
        $trips = $this->api($this->me, 'GET', '/trips')->json();
        $this->assertCount(5, array_filter(array_column($trips, 'group'), fn (?array $g): bool => $g !== null && $g['meetingPoint']['place'] === 'Gate 3'));
        $this->assertCount(5, array_filter($trips, fn (array $t): bool => $t['group'] === null && $t['openRequests'][0]['meetingPoint'] === null));
    }
}
