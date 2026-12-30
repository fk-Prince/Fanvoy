<?php

declare(strict_types=1);

namespace Tests\Feature\Matching;

use App\Domain\Groups\AgeFit;
use App\Domain\Groups\GroupAccess;
use App\Domain\Matching\Suggestions;
use App\Domain\Plans\AnswerLimits;
use App\Domain\Plans\PlanInput;
use App\Events\Changed;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Message;
use App\Models\Plan;
use App\Models\User;
use App\Support\Iso;
use App\Support\ServiceError;
use App\Views\ConcertView;
use App\Views\GroupView;
use App\Views\PublicUserView;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** What must not be worked out about others by looking at what the server shows and hides. */
class HiddenFactsTest extends TestCase
{
    private User $me;

    private Concert $show;

    protected function setUp(): void
    {
        parent::setUp();
        $this->me = User::factory()->create();
        $this->show = $this->concert();
    }

    /** @param  array<string, mixed>  $changes */
    private function save(array $changes = [], ?Concert $show = null, ?User $as = null): TestResponse
    {
        $show ??= $this->show;

        return $this->api($as ?? $this->me, 'PUT', "/concerts/{$show->id}/plan", $this->input($changes, $show));
    }

    /**
     * @param  array<string, mixed>  $changes
     * @return array<string, mixed>
     */
    private function input(array $changes = [], ?Concert $show = null): array
    {
        $day = Iso::date(($show ?? $this->show)->starts_at);

        return [
            'ticketStatus' => 'have', 'ticketSection' => null, 'originCity' => 'Lisbon', 'originCountry' => 'PT', 'arrivalDate' => $day,
            'departureDate' => $day, 'budget' => null, 'needs' => ['company'], 'room' => null, 'ageRange' => ['min' => 18, 'max' => 99], ...$changes,
        ];
    }

    /** @param  array<string, mixed>  $changes */
    private function saveProfile(array $changes = []): TestResponse
    {
        return $this->api($this->me, 'PUT', '/profile', [
            'displayName' => 'Sam', 'birthDate' => '1995-01-01', 'homeCity' => 'Lisbon', 'homeCountry' => 'PT', 'languages' => ['en'],
            'bio' => '', 'style' => null, 'favoriteArtistIds' => [], 'gender' => null, ...$changes,
        ]);
    }

    private function ages(int $min, int $max): array
    {
        return ['ageRange' => ['min' => $min, 'max' => $max]];
    }

    // ---------- Changing answers to look again ----------

    /** @return list<array{int, int}> every pair that a plan accepts */
    private function possibleAges(): array
    {
        $pairs = [];
        for ($min = 17; $min <= 100; $min++) {
            for ($max = 17; $max <= 100; $max++) {
                try {
                    PlanInput::columns($this->input($this->ages($min, $max)));
                    $pairs[] = [$min, $max];
                } catch (ServiceError) {
                    continue;
                }
            }
        }

        return $pairs;
    }

    public function test_no_number_of_tries_tells_an_age_more_closely_than_one_step(): void
    {
        $possible = $this->possibleAges();
        foreach ($possible as [$min, $max]) {
            $this->assertGreaterThanOrEqual(10, $max - $min + 1);
        }
        $member = User::factory()->create();
        $group = $this->group($this->show, $member);
        $mine = $this->plan($this->me, $this->show);
        // What someone sees who tries every range there is, for a member of every age.
        $seen = [];
        foreach (range(18, 99) as $age) {
            $member->update(['birth_date' => now()->subYears($age)->subDays(10)->toDateString()]);
            $answers = '';
            foreach ($possible as [$min, $max]) {
                $answers .= $min <= $age && $age <= $max ? '1' : '0';
            }
            foreach (array_rand($possible, 4) as $i) {
                $mine->update(['age_min' => $possible[$i][0], 'age_max' => $possible[$i][1]]);
                $this->assertSame($answers[$i] === '1', GroupAccess::canSee($group->id, $this->me->id));
            }
            $this->assertStringContainsString('1', $answers, "Someone of {$age} fits nobody's limits.");
            $seen[$answers][] = $age;
        }
        $this->assertCount(16, $seen);
        $this->assertSame(range(18, 24), reset($seen));
        foreach ($seen as $alike) {
            $this->assertGreaterThanOrEqual(5, count($alike));
        }
    }

    public function test_no_number_of_tries_tells_a_budget_more_closely_than_one_step(): void
    {
        mt_srand(11);
        $mine = $this->plan($this->me, $this->show, ['budget_currency' => 'EUR', 'budget_minor' => 1]);
        $member = User::factory()->create();
        $theirs = $this->plan($member, $this->show, ['budget_currency' => 'EUR', 'budget_minor' => 1]);
        $this->group($this->show, $member);
        $different = 0;
        for ($i = 0; $i < 60; $i++) {
            $mine->update(['budget_currency' => ['EUR', 'USD', 'JPY', 'MXN', 'KWD', 'GBP'][$i % 6], 'budget_minor' => (int) (10 ** (mt_rand(300, 650) / 100))]);
            $answers = [];
            foreach ([33000, 40123, 46999, 47000] as $budget) {
                $theirs->update(['budget_minor' => $budget]);
                $answers[] = array_map(fn (array $s): array => [$s['score'], $s['reasons']], app(Suggestions::class)->for($this->me, $this->show->id));
            }
            $this->assertSame($answers[0], $answers[1]);
            $this->assertSame($answers[0], $answers[2]);
            $different += $answers[0] === $answers[3] ? 0 : 1;
        }
        // The next step can be told apart: that is what is left to find.
        $this->assertGreaterThan(0, $different);
    }

    public function test_older_plans_are_widened_to_the_steps(): void
    {
        mt_srand(5);
        $pairs = [[18, 18], [18, 24], [22, 26], [27, 27], [25, 34], [94, 95], [95, 99], [99, 99], [18, 99], [89, 90]];
        for ($i = 0; $i < 60; $i++) {
            $pairs[] = [$min = mt_rand(18, 99), mt_rand($min, 99)];
        }
        $plans = array_map(fn (array $p) => $this->plan(User::factory()->create(), $this->show, ['age_min' => $p[0], 'age_max' => $p[1]]), $pairs);
        $widen = require database_path('migrations/2026_12_29_000002_widen_age_limits_to_steps.php');
        $possible = $this->possibleAges();
        foreach (['once', 'twice'] as $_) {
            $widen->up();
            foreach ($plans as $i => $plan) {
                $plan->refresh();
                $this->assertContains([$plan->age_min, $plan->age_max], $possible);
                $this->assertTrue($plan->age_min <= $pairs[$i][0] && $plan->age_max >= $pairs[$i][1]);
            }
        }
        $this->assertSame([[18, 29], [18, 29], [18, 29], [25, 34], [25, 34], [90, 99], [90, 99], [90, 99], [18, 99], [85, 94]],
            array_map(fn (Plan $p): array => [$p->age_min, $p->age_max], array_slice($plans, 0, 10)));
    }

    public function test_age_limits_count_for_all_concerts_and_survive_withdrawing(): void
    {
        $this->show->update(['starts_at' => now()->addDays(90), 'ends_at' => now()->addDays(91)]);
        $other = $this->concert(artist: 'Second');
        $this->save($this->ages(18, 39))->assertOk();
        // The same limits for another concert are nothing new, and saving without a change is not a change.
        $this->save($this->ages(18, 39), $other)->assertOk();
        $this->save([...$this->ages(18, 39), 'ticketSection' => 'Floor'])->assertOk();
        $this->assertSame(0, DB::table('answer_changes')->where('kind', 'age_limits')->count());

        $this->save($this->ages(18, 44))->assertOk();
        $this->save($this->ages(18, 49), $other)->assertOk();
        // Other limits for a new concert are a change too.
        $this->save($this->ages(18, 54), $this->concert(artist: 'Third'))->assertOk();
        $this->assertCode('too_many_changes', $this->save($this->ages(18, 59), $this->concert(artist: 'Fourth'))->assertStatus(409));
        $this->assertCode('too_many_changes', $this->save($this->ages(18, 59)));
        $this->api($this->me, 'DELETE', "/concerts/{$this->show->id}/plan")->assertNoContent();
        $this->assertCode('too_many_changes', $this->save($this->ages(18, 59)));
        // Nothing of the refused plan is stored, and one without new limits still goes through.
        $this->save([...$this->ages(18, 44), 'originCity' => 'Porto'])->assertOk();

        // One more the next day, then none until the first ones are a month old.
        $this->travel(25)->hours();
        $this->save($this->ages(18, 59))->assertOk();
        $this->travel(3)->days();
        $this->assertCode('too_many_changes', $this->save($this->ages(18, 64)));
        $this->travel(27)->days();
        $this->save($this->ages(18, 64))->assertOk();
    }

    public function test_budget_and_room_have_their_own_few_changes(): void
    {
        $budget = fn (int $minor): array => ['budget' => ['minor' => $minor, 'currency' => 'EUR']];
        $this->save($budget(100))->assertOk();
        // Another concert really costs something else.
        $this->save($budget(5000), $this->concert(artist: 'Second'))->assertOk();
        for ($i = 1; $i <= 3; $i++) {
            $this->save($budget(100 + $i))->assertOk();
        }
        $this->assertCode('too_many_changes', $this->save($budget(200)));

        $room = fn (string $gender): array => [...$budget(103), 'needs' => ['room'], 'room' => ['type' => 'own_bed', 'gender' => $gender]];
        foreach (['any', 'same_only', 'any', 'same_only', 'any'] as $gender) {
            $this->save($room($gender))->assertOk();
        }
        $this->assertCode('too_many_changes', $this->save($room('same_only')));
        $this->assertSame(8, DB::table('answer_changes')->count());
    }

    public function test_gender_changes_are_few_and_the_first_profile_is_free(): void
    {
        $this->me = User::factory()->withoutProfile()->create();
        $this->saveProfile(['gender' => 'woman'])->assertOk();
        $this->saveProfile(['gender' => 'woman', 'bio' => 'Hi'])->assertOk();
        $this->saveProfile(['gender' => 'man'])->assertOk();
        $this->saveProfile(['gender' => 'nonbinary'])->assertOk();
        $this->assertCode('too_many_changes', $this->saveProfile(['gender' => null, 'displayName' => 'Other'])->assertStatus(409));
        $this->assertSame(['nonbinary', 'Sam'], [$this->me->refresh()->gender, $this->me->display_name]);
        $this->saveProfile(['gender' => 'nonbinary', 'displayName' => 'Other'])->assertOk();
        $this->travel(2)->days();
        $this->saveProfile()->assertOk();
        $this->travel(2)->days();
        $this->assertCode('too_many_changes', $this->saveProfile(['gender' => 'man']));
    }

    public function test_ticket_section_and_travel_city_have_their_own_few_changes(): void
    {
        foreach (['ticketSection' => 'section', 'originCity' => 'origin'] as $field => $kind) {
            $this->show = $this->concert(artist: $kind);
            $this->save([$field => 'Start'])->assertOk();
            foreach (['A', 'B', 'C'] as $value) {
                $this->save([$field => $value])->assertOk();
            }
            $this->assertCode('too_many_changes', $this->save([$field => 'D'])->assertStatus(409));
            $this->save([$field => 'C', 'departureDate' => Iso::date($this->show->starts_at->addDay())])->assertOk();
            // The first answer for another concert is free.
            $this->save([$field => 'E'], $this->concert(artist: "{$kind} two"))->assertOk();
            $this->assertSame(3, DB::table('answer_changes')->where('kind', $kind)->count());
            $this->travel(25)->hours();
            foreach (['D', 'E', 'F'] as $value) {
                $this->save([$field => $value])->assertOk();
            }
            $this->travel(25)->hours();
            $this->assertCode('too_many_changes', $this->save([$field => 'G']));
        }
    }

    private function bornYearsAgo(int $years, int $days = 3): string
    {
        return Iso::date(now()->utc()->subYears($years)->subDays($days));
    }

    public function test_birth_date_changes_are_few_so_that_nobody_can_try_ages(): void
    {
        $host = User::factory()->aged(27)->create();
        $this->plan($host, $this->show, ['age_min' => 25, 'age_max' => 34]);
        $group = $this->group($this->show, $host);
        $this->me = User::factory()->withoutProfile()->create();
        $sees = fn (): bool => GroupAccess::canSee($group->id, $this->me->id);
        // The first date is free, and so is saving it again.
        $this->saveProfile(['birthDate' => $this->bornYearsAgo(48)])->assertOk();
        $this->saveProfile(['birthDate' => $this->bornYearsAgo(48), 'bio' => 'Hi'])->assertOk();
        $this->assertSame(0, DB::table('answer_changes')->count());
        $this->plan($this->me, $this->show);

        $this->saveProfile(['birthDate' => $this->bornYearsAgo(35)])->assertOk();
        $this->assertFalse($sees());
        $this->assertCode('too_many_changes', $this->saveProfile(['birthDate' => $this->bornYearsAgo(30), 'displayName' => 'Other'])->assertStatus(409));
        $this->assertSame([$this->bornYearsAgo(35), 'Sam'], [Iso::date($this->me->refresh()->birth_date), $this->me->display_name]);
        $this->assertFalse($sees());
        $this->travel(25)->hours();
        $this->saveProfile(['birthDate' => $this->bornYearsAgo(30)])->assertOk();
        $this->assertTrue($sees());
        $this->travel(3)->days();
        $this->assertCode('too_many_changes', $this->saveProfile(['birthDate' => $this->bornYearsAgo(40)]));
        $this->travel(28)->days();
        $this->saveProfile(['birthDate' => $this->bornYearsAgo(40)])->assertOk();
    }

    public function test_a_change_counts_once_even_when_it_is_saved_again_for_a_new_concert(): void
    {
        $this->me->update(['birth_date' => $this->bornYearsAgo(48), 'gender' => 'woman']);
        $tries = 0;
        AnswerLimits::whileSaving($this->me, function () use (&$tries): User {
            $mine = User::query()->findOrFail($this->me->id);
            $mine->update(['birth_date' => $this->bornYearsAgo(30), 'gender' => 'man']);
            if (++$tries === 1) {
                // A concert that nobody had locked.
                $this->membership($this->group($this->show, User::factory()->create()), $this->me, 'requested');
            }

            return $mine;
        });
        $this->assertSame(2, $tries);
        $this->assertSame(['birth_date', 'gender'], DB::table('answer_changes')->orderBy('kind')->pluck('kind')->all());
    }

    public function test_an_answer_under_18_is_remembered_and_uses_no_change(): void
    {
        $this->assertCode('underage', $this->saveProfile(['birthDate' => $this->bornYearsAgo(17)]));
        $this->assertNotNull($this->me->refresh()->profile_refused_until);
        $this->assertCode('underage', $this->saveProfile(['birthDate' => $this->bornYearsAgo(30)]));
        $this->assertSame(0, DB::table('answer_changes')->count());
    }

    public function test_nobody_changes_their_age_inside_a_group(): void
    {
        [$host, $member] = User::factory()->count(2)->create();
        $this->plan($host, $this->show, ['age_max' => 34]);
        $group = $this->group($this->show, $host);
        $this->me->update(['birth_date' => $this->bornYearsAgo(28)]);
        $this->membership($group, $this->me);
        // The same refusal whether the others' limits allow the new age or not: it must not tell their limits.
        foreach ([48, 30] as $age) {
            $this->assertCode('leave_group_first', $this->saveProfile(['birthDate' => $this->bornYearsAgo($age)])->assertStatus(409));
        }
        $this->assertSame($this->bornYearsAgo(28), Iso::date($this->me->refresh()->birth_date));
        $this->assertSame(0, DB::table('answer_changes')->count());
        // Correcting the day without another age is fine, and so is everything else.
        $this->saveProfile(['birthDate' => $this->bornYearsAgo(28), 'bio' => 'Hi'])->assertOk();
        $this->saveProfile(['birthDate' => $this->bornYearsAgo(28, 4)])->assertOk();

        // Alone in a group, or in one for a past concert, nobody is misled.
        DB::table('memberships')->where('user_id', $host->id)->update(['status' => 'left']);
        $this->travel(25)->hours();
        $this->saveProfile(['birthDate' => $this->bornYearsAgo(48)])->assertOk();
        DB::table('answer_changes')->delete();
        $this->membership($group, $member);
        $this->assertCode('leave_group_first', $this->saveProfile(['birthDate' => $this->bornYearsAgo(30)]));
        $this->show->update(['starts_at' => now()->subDays(2), 'ends_at' => now()->subDay()]);
        $this->saveProfile(['birthDate' => $this->bornYearsAgo(30)])->assertOk();
    }

    public function test_requests_that_a_new_age_does_not_fit_are_cancelled(): void
    {
        $this->me->update(['birth_date' => $this->bornYearsAgo(28)]);
        $this->plan($this->me, $this->show);
        $asked = function (int $ageMax, string $status): Membership {
            $this->plan($host = User::factory()->create(), $this->show, ['age_max' => $ageMax]);

            return $this->membership($this->group($this->show, $host), $this->me, $status);
        };
        $rows = [$asked(34, 'requested'), $asked(34, 'waitlisted'), $asked(99, 'requested')];
        Event::fake([Changed::class]);
        $this->saveProfile(['birthDate' => $this->bornYearsAgo(48)])->assertOk();
        $this->assertSame(['left', 'left', 'requested'], array_map(fn (Membership $m): string => $m->refresh()->status, $rows));
        $this->assertNotNull($rows[0]->lastChangeTo('left'));
        $this->api($this->me, 'GET', "/groups/{$rows[0]->group_id}")->assertStatus(404);
        $organizer = Group::query()->findOrFail($rows[0]->group_id)->organizer_id;
        Event::assertDispatched(Changed::class, fn (Changed $e): bool => $e->topics === ['groups'] && in_array($organizer, $e->userIds, true));
    }

    public function test_changes_are_forgotten_with_the_account(): void
    {
        $this->save()->assertOk();
        $this->save($this->ages(18, 49))->assertOk();
        $this->assertSame(1, DB::table('answer_changes')->count());
        config(['fanvoy.account_deletion' => true]);
        $this->api($this->me, 'DELETE', '/auth/account')->assertNoContent();
        $this->assertSame(0, DB::table('answer_changes')->count());
    }

    // ---------- Groups whose age limits do not fit ----------

    /** Every way to touch a group says the same as for one that does not exist. */
    private function assertGone(Group $group): void
    {
        foreach ([['GET', ''], ['POST', '/request', ['note' => '']], ['GET', '/messages'], ['PUT', '', ['name' => 'x', 'maximumMembers' => 4]]] as $call) {
            $this->assertCode('not_found', $this->api($this->me, $call[0], "/groups/{$group->id}{$call[1]}", $call[2] ?? [])->assertStatus(404));
        }
        $this->assertSame(0, $this->api($this->me, 'GET', "/concerts/{$this->show->id}")->json('openGroupCount'));
    }

    public function test_a_group_that_does_not_fit_by_age_does_not_exist(): void
    {
        [$organizer, $member] = [User::factory()->create(), User::factory()->aged(50)->create()];
        $group = $this->group($this->show, $organizer, [$member]);
        // Without a plan of one's own, only the limits of the members can say no.
        $this->api($this->me, 'GET', "/groups/{$group->id}")->assertOk();
        $this->plan($this->me, $this->show, ['age_max' => 49]);
        $this->assertGone($group);
        $this->plan($this->me, $this->concert(artist: 'Second'));
        DB::table('plans')->where('user_id', $this->me->id)->update(['age_max' => 50]);
        $this->api($this->me, 'GET', "/groups/{$group->id}")->assertOk();

        DB::table('plans')->where('user_id', $member->id)->update(['age_min' => 26]);
        $this->assertGone($group);
        DB::table('plans')->where('user_id', $this->me->id)->update(['status' => 'withdrawn']);
        $this->assertGone($group);
        // A member without a plan has no limits.
        DB::table('plans')->where('user_id', $member->id)->update(['status' => 'withdrawn']);
        $this->api($this->me, 'GET', "/groups/{$group->id}")->assertOk();
    }

    public function test_members_and_people_who_wait_still_see_the_group(): void
    {
        $organizer = User::factory()->create();
        $group = $this->group($this->show, $organizer);
        $mine = $this->membership($group, $this->me, 'requested');
        DB::table('plans')->where('user_id', $organizer->id)->update(['age_min' => 60]);
        foreach (['requested' => 200, 'waitlisted' => 200, 'member' => 200, 'declined' => 404, 'left' => 404, 'removed' => 404] as $status => $expected) {
            $mine->update(['status' => $status]);
            $this->api($this->me, 'GET', "/groups/{$group->id}")->assertStatus($expected);
        }
        // After cancelling there is nothing left to show.
        $mine->update(['status' => 'requested']);
        $this->assertSame('null', $this->api($this->me, 'DELETE', "/groups/{$group->id}/request")->assertOk()->getContent());
        // A block hides it even from someone who waits.
        $mine->update(['status' => 'requested']);
        $this->block($organizer, $this->me);
        $this->assertGone($group);
    }

    public function test_the_database_and_the_code_agree_about_ages(): void
    {
        mt_srand(7);
        $organizer = User::factory()->create();
        $theirs = $this->plan($organizer, $this->show);
        $group = $this->group($this->show, $organizer);
        $mine = $this->plan($this->me, $this->show);
        $seen = [];
        foreach (['2027-02-28', '2027-03-01', '2028-02-29', '2028-03-01'] as $today) {
            $this->travelTo("{$today}T10:00:00Z");
            for ($i = 0; $i < 60; $i++) {
                $birthday = fn (): string => mt_rand(1997, 2000).['-02-28', '-03-01', '-03-02', '-02-27'][mt_rand(0, 3)];
                $leap = fn (): string => mt_rand(0, 2) === 0 ? ['1996', '2000'][mt_rand(0, 1)].'-02-29' : $birthday();
                $this->me->update(['birth_date' => $leap()]);
                $organizer->update(['birth_date' => $leap()]);
                foreach ([$mine, $theirs] as $plan) {
                    $plan->update(['age_min' => mt_rand(25, 29), 'age_max' => mt_rand(29, 32)]);
                }
                $fits = AgeFit::fits($group, $this->me->refresh(), $mine);
                $this->assertSame($fits, GroupAccess::canSee($group->id, $this->me->id));
                $seen[(int) $fits] = true;
            }
        }
        $this->assertCount(2, $seen);
    }

    // ---------- Rough scores ----------

    public function test_scores_come_in_tens_and_the_order_within_ten_says_nothing(): void
    {
        $this->plan($this->me, $this->show, ['budget_minor' => 50000, 'budget_currency' => 'EUR']);
        $host = function (int $budget, array $fields = []): Group {
            $user = User::factory()->create();
            $this->plan($user, $this->show, ['budget_minor' => $budget, 'budget_currency' => 'EUR']);

            return $this->group($this->show, $user, [], $fields);
        };
        // Exact scores from 70.4 to 77.5. The best one is the youngest and has the most places.
        $second = $host(34500, ['created_at' => now()->subDays(2)]);
        $third = $host(36000, ['created_at' => now()->subDay()]);
        $fourth = $host(50000);
        $small = $host(35000, ['maximum_members' => 3]);
        $answer = $this->api($this->me, 'GET', "/concerts/{$this->show->id}/suggestions")->assertOk()->json();
        $this->assertSame([70, 70, 70, 70], array_column($answer, 'score'));
        $this->assertSame([$small->id, $second->id, $third->id, $fourth->id], array_column(array_column($answer, 'group'), 'id'));
    }

    // ---------- Suspended members ----------

    public function test_a_suspended_member_is_a_place_without_a_person(): void
    {
        $this->plan($this->me, $this->show);
        $organizer = User::factory()->create();
        $gone = User::factory()->create([
            'display_name' => 'Hidden Hana', 'bio' => 'Call 555 1234', 'home_city' => 'Akureyri', 'home_country' => 'IS', 'languages' => ['is'],
            'style' => 'back', 'verification' => 'provider', 'photo_path' => 'photos/x.jpg', 'suspended_at' => now(),
        ]);
        $group = $this->group($this->show, $organizer, [$gone], ['maximum_members' => 4]);
        $views = [
            $this->api($this->me, 'GET', "/groups/{$group->id}")->json(),
            $this->api($this->me, 'GET', "/concerts/{$this->show->id}/suggestions")->json('0.group'),
            $this->api($organizer, 'GET', "/groups/{$group->id}")->json(),
            $this->api($organizer, 'GET', '/trips')->json('0.group'),
        ];
        foreach ($views as $view) {
            $this->assertSame(2, $view['openSpots']);
            $this->assertCount(2, $view['members']);
            $this->assertSame([
                'id' => $gone->id, 'displayName' => 'Fanvoy member', 'photoUri' => null, 'homeCity' => '', 'homeCountry' => null, 'languages' => [],
                'bio' => '', 'style' => null, 'verification' => 'none', 'favoriteArtistNames' => [],
            ], array_diff_key($view['members'][1], ['isOrganizer' => 0, 'joinedAt' => 0, 'isMe' => 0]));
        }
        $this->assertEqualsCanonicalizing(array_keys(PublicUserView::of($gone)), array_keys(PublicUserView::withheld($gone)));
        $this->api($organizer, 'DELETE', "/groups/{$group->id}/members/{$gone->id}")->assertOk()->assertJsonCount(1, 'members');
    }

    public function test_a_suspended_members_old_messages_carry_no_name(): void
    {
        [$organizer, $gone] = [User::factory()->create(), User::factory()->create(['display_name' => 'Hidden Hana', 'photo_path' => 'photos/x.jpg'])];
        $group = $this->group($this->show, $organizer, [$gone]);
        Message::query()->create(['group_id' => $group->id, 'sender_id' => $gone->id, 'text' => 'See you there', 'sent_at' => now()]);
        $sender = fn (): array => [
            $this->api($organizer, 'GET', "/groups/{$group->id}/messages")->assertOk()->json('0.sender'),
            $this->api($organizer, 'GET', '/chats')->assertOk()->json('0.lastMessage.sender'),
        ];
        $this->assertSame(['Hidden Hana', 'Hidden Hana'], array_column($sender(), 'displayName'));
        $gone->update(['suspended_at' => now()]);
        foreach ($sender() as $shown) {
            $this->assertSame(['id' => $gone->id, 'displayName' => 'Fanvoy member', 'photoUri' => null], $shown);
        }
        $this->assertSame('See you there', $this->api($organizer, 'GET', "/groups/{$group->id}/messages")->json('0.text'));
        $gone->update(['suspended_at' => null]);
        $this->assertSame(['Hidden Hana', 'Hidden Hana'], array_column($sender(), 'displayName'));
    }

    // ---------- Number of open groups ----------

    public function test_the_number_of_open_groups_leaves_out_hidden_ones(): void
    {
        $count = fn (?User $as): ?int => $this->api($as, 'GET', "/concerts/{$this->show->id}")->assertOk()->json('openGroupCount');
        [$blocked, $older, $friend] = [User::factory()->create(), User::factory()->aged(60)->create(), User::factory()->create()];
        foreach ([$blocked, $older, $friend] as $person) {
            $this->group($this->show, $person);
        }
        $this->assertSame(3, $count($this->me));
        $this->block($blocked, $this->me);
        $this->assertSame(2, $count($this->me));
        $this->plan($this->me, $this->show, ['age_max' => 40]);
        $this->assertSame(1, $count($this->me));
        $this->assertSame(3, $count($friend));
        // Signing out must not show the difference.
        $this->assertNull($count(null));
        $this->assertNull($this->api(null, 'GET', '/concerts')->json('0.openGroupCount'));
        $this->assertSame(1, $this->api($this->me, 'GET', '/concerts')->json('0.openGroupCount'));
    }

    public function test_a_longer_list_takes_no_more_queries(): void
    {
        $queries = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            ConcertView::many(Concert::query()->get(), $this->me->id);
            GroupView::many(Group::query()->get(), $this->me->id);

            return count(DB::getQueryLog());
        };
        $this->group($this->show, User::factory()->create());
        $few = $queries();
        foreach (['Second', 'Third', 'Fourth'] as $artist) {
            $this->group($this->concert(artist: $artist), User::factory()->create());
        }
        $this->assertSame($few, $queries());
    }
}
