<?php

declare(strict_types=1);

namespace Tests\Feature\Matching;

use App\Domain\Matching\Suggestions;
use App\Models\Artist;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Plan;
use App\Models\Report;
use App\Models\User;
use App\Support\Iso;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class SuggestionsTest extends TestCase
{
    private User $me;

    private Concert $show;

    protected function setUp(): void
    {
        parent::setUp();
        $this->me = User::factory()->create();
        $this->show = $this->concert();
    }

    private function ask(?User $as = null): TestResponse
    {
        return $this->api($as ?? $this->me, 'GET', "/concerts/{$this->show->id}/suggestions");
    }

    /** @return list<string> */
    private function ids(?User $as = null): array
    {
        return array_column(array_column($this->ask($as)->assertOk()->json(), 'group'), 'id');
    }

    /** @param  list<string>  $names */
    private function likes(User $user, array $names): void
    {
        foreach ($names as $i => $name) {
            $artist = Artist::query()->firstWhere('name', $name) ?? Artist::query()->create(['name' => $name, 'genres' => [Str::lower($name)]]);
            $user->favoriteArtists()->attach($artist->id, ['position' => $i]);
        }
    }

    private function person(array $fields = []): User
    {
        return User::factory()->create($fields);
    }

    // ---------- Who may ask ----------

    public function test_guests_suspended_people_and_people_without_a_profile_are_refused(): void
    {
        $path = "/concerts/{$this->show->id}/suggestions";
        $this->assertCode('not_signed_in', $this->api(null, 'GET', $path)->assertStatus(401));
        $this->assertCode('account_suspended', $this->ask($this->person(['suspended_at' => now()]))->assertStatus(403));
        $this->assertCode('profile_required', $this->ask(User::factory()->withoutProfile()->create())->assertStatus(403));
    }

    public function test_unknown_and_malformed_ids_are_not_found(): void
    {
        foreach ([(string) Str::uuid(), 'nope', '1;drop', $this->me->id] as $id) {
            $this->assertCode('not_found', $this->api($this->me, 'GET', '/concerts/'.rawurlencode($id).'/suggestions')->assertStatus(404));
        }
    }

    public function test_an_active_plan_is_needed(): void
    {
        $this->group($this->show, $this->person());
        $this->assertCode('plan_required', $this->ask()->assertStatus(409));
        $this->plan($this->me, $this->show, ['status' => 'withdrawn']);
        $this->assertCode('plan_required', $this->ask());
        $this->plan($this->me, $this->concert(artist: 'Someone Else'));
        $this->assertCode('plan_required', $this->ask());
    }

    public function test_a_closed_concert_says_so_before_asking_for_a_plan(): void
    {
        $this->show->update(['status' => 'cancelled']);
        $this->assertCode('concert_closed', $this->ask());
        $this->show->update(['status' => 'scheduled', 'starts_at' => now()->subHours(5), 'ends_at' => now()->subHour()]);
        $this->assertCode('concert_closed', $this->ask());
        $this->show->update(['starts_at' => now()->addDay(), 'ends_at' => now()->addDays(2), 'checked' => false]);
        foreach (User::factory()->count(3)->create() as $reporter) {
            Report::query()->create(['reporter_id' => $reporter->id, 'target_type' => 'concert', 'target_id' => $this->show->id, 'reason' => 'fake']);
        }
        $this->assertCode('concert_closed', $this->ask());
        $this->show->update(['checked' => true, 'status' => 'postponed']);
        $this->assertCode('plan_required', $this->ask());
    }

    // ---------- What comes back ----------

    public function test_groups_come_best_first_with_a_score_and_reasons(): void
    {
        $this->plan($this->me, $this->show, ['budget_minor' => 50000, 'budget_currency' => 'USD', 'ticket_section' => 'Floor']);
        $far = $this->person(['languages' => ['ja'], 'home_city' => 'Tokyo', 'home_country' => 'JP']);
        $this->plan($far, $this->show, ['origin_city' => 'Tokyo', 'origin_country' => 'JP', 'budget_minor' => 5000, 'budget_currency' => 'JPY']);
        $near = $this->person();
        $this->plan($near, $this->show, ['budget_minor' => 45000, 'budget_currency' => 'EUR', 'ticket_section' => ' floor']);
        $low = $this->group($this->show, $far);
        $others = User::factory()->count(2)->create();
        foreach (['FLOOR', 'Balcony'] as $i => $section) {
            $this->plan($others[$i], $this->show, ['budget_minor' => 45000, 'budget_currency' => 'EUR', 'ticket_section' => $section]);
        }
        $high = $this->group($this->show, $near, $others->all());
        $other = $this->group($this->concert(artist: 'Someone Else'), $this->person());

        $answer = $this->ask()->assertOk()->json();
        $this->assertSame([$high->id, $low->id], array_column(array_column($answer, 'group'), 'id'));
        $this->assertNotContains($other->id, $this->ids());
        $this->assertSame(['group', 'score', 'isClose', 'reasons'], array_keys($answer[0]));
        // Travel 25, budget 20, section 15, language 10, and half of music and style, which nobody answered: 85, shown as 80.
        $this->assertSame(80, $answer[0]['score']);
        $this->assertTrue($answer[0]['isClose']);
        $this->assertSame([
            ['kind' => 'same_city', 'city' => 'Lisbon'], ['kind' => 'similar_budget'], ['kind' => 'same_section', 'section' => 'Floor'],
        ], $answer[0]['reasons']);
        $this->assertSame(['score' => 20, 'isClose' => false, 'reasons' => []], array_diff_key($answer[1], ['group' => 0]));
    }

    public function test_each_group_is_the_group_view_a_stranger_gets(): void
    {
        $this->plan($this->me, $this->show);
        [$organizer, $member, $asking] = User::factory()->count(3)->create();
        $group = $this->group($this->show, $organizer, [$member]);
        $this->membership($group, $asking, 'requested');
        $group->meetingPoint()->create(['set_by' => $organizer->id, 'place' => 'Secret door', 'at' => now()->addDays(30)]);
        $view = $this->ask()->json('0.group');
        $this->assertSame($group->id, $view['id']);
        $this->assertSame([$organizer->id, $member->id], array_column($view['members'], 'id'));
        $this->assertSame(['kind' => 'none'], $view['viewer']);
        $this->assertSame([], $view['requests']);
        $this->assertNull($view['meetingPoint']);
        $this->assertSame($this->show->id, $view['concert']['id']);
        $this->assertStringNotContainsString($asking->id, json_encode($view));
    }

    public function test_an_empty_answer_is_a_list(): void
    {
        $this->plan($this->me, $this->show);
        $this->assertSame('[]', $this->ask()->assertOk()->getContent());
    }

    public function test_groups_i_already_asked_say_so(): void
    {
        $this->plan($this->me, $this->show);
        $asked = $this->group($this->show, $this->person());
        $this->membership($asked, $this->me, 'requested');
        $this->assertSame('requested', $this->ask()->json('0.group.viewer.kind'));
    }

    // ---------- Groups that are left out ----------

    public function test_a_block_with_any_member_hides_the_group_both_ways(): void
    {
        $this->plan($this->me, $this->show);
        [$iBlocked, $blockedMe, $noPlan, $friend] = User::factory()->count(4)->create();
        $this->group($this->show, $this->person(), [$iBlocked]);
        $this->group($this->show, $this->person(), [$blockedMe]);
        // A member who takes no part in the matching still hides the group.
        $this->group($this->show, $this->person(), [$noPlan]);
        DB::table('plans')->where('user_id', $noPlan->id)->update(['status' => 'withdrawn']);
        $fine = $this->group($this->show, $friend);
        $this->block($this->me, $iBlocked);
        $this->block($blockedMe, $this->me);
        $this->block($noPlan, $this->me);
        $this->block($iBlocked, $friend);
        $this->assertSame([$fine->id], $this->ids());
    }

    public function test_my_own_full_closed_and_former_groups_are_left_out(): void
    {
        $this->plan($this->me, $this->show);
        $this->group($this->show, $this->me, [$this->person()]);
        $this->group($this->show, $this->person(), [$this->person()], ['maximum_members' => 2]);
        $this->group($this->show, $this->person(), [], ['status' => 'closed']);
        // The stored status is behind.
        $this->group($this->show, $this->person(), [$this->person()], ['maximum_members' => 2, 'status' => 'open']);
        $this->membership($this->group($this->show, $this->person()), $this->me, 'removed');
        // Removed long ago and changed since: still removed.
        $since = $this->membership($this->group($this->show, $this->person()), $this->me, 'removed');
        $since->moveTo('left', now());
        $since->save();
        $this->assertSame([], $this->ids());

        $declined = $this->group($this->show, $this->person());
        $this->membership($declined, $this->me, 'declined');
        $this->assertSame([$declined->id], $this->ids());
    }

    public function test_age_limits_and_rooms_leave_groups_out_without_a_word(): void
    {
        $this->plan($this->me, $this->show, ['age_max' => 40, 'needs' => ['room'], 'room_type' => 'own_bed', 'room_gender' => 'same_only']);
        $this->me->update(['gender' => 'woman']);
        $room = ['needs' => ['room'], 'room_type' => 'shared_bed', 'room_gender' => 'any'];
        $host = function (User $user, array $plan): Group {
            $this->plan($user, $this->show, $plan);

            return $this->group($this->show, $user);
        };
        $host(User::factory()->aged(45)->create(['gender' => 'woman']), $room);
        $host($this->person(['gender' => 'woman']), [...$room, 'age_min' => 30]);
        $host($this->person(['gender' => 'man']), $room);
        $host($this->person(['gender' => 'woman']), []);
        $fits = $host($this->person(['gender' => 'woman']), $room);
        $this->assertSame([$fits->id], $this->ids());
    }

    public function test_suspended_people_and_people_without_a_plan_do_not_count(): void
    {
        $this->plan($this->me, $this->show);
        // Nobody could let me in.
        $this->group($this->show, $this->person(['suspended_at' => now()]), [$this->person()]);
        // Nobody left to match with.
        $alone = $this->person();
        $this->group($this->show, $alone);
        DB::table('plans')->where('user_id', $alone->id)->update(['status' => 'withdrawn']);

        $organizer = $this->person(['languages' => ['ja'], 'home_city' => 'Tokyo', 'home_country' => 'JP']);
        $this->plan($organizer, $this->show, ['origin_city' => 'Tokyo', 'origin_country' => 'JP']);
        [$suspended, $noPlan] = [$this->person(['suspended_at' => now()]), $this->person()];
        $group = $this->group($this->show, $organizer, [$suspended, $noPlan], ['maximum_members' => 4]);
        DB::table('plans')->where('user_id', $noPlan->id)->update(['status' => 'withdrawn']);
        $answer = $this->ask()->assertOk()->assertJsonCount(1)->json(0);
        $this->assertSame($group->id, $answer['group']['id']);
        // Only the organizer from Tokyo counts, although the two others also travel from Lisbon and speak English.
        $this->assertSame([], $answer['reasons']);
        $this->assertSame(30, $answer['score']);
        // Asking to join would still be refused because of their age limits.
        DB::table('plans')->where('user_id', $suspended->id)->update(['age_min' => 50]);
        $this->assertSame([], $this->ids());
        $this->assertCode('not_found', $this->api($this->me, 'POST', "/groups/{$group->id}/request", ['note' => '']));
        DB::table('plans')->where('user_id', $suspended->id)->update(['age_min' => 18]);
        // They still use a place.
        $this->assertSame(1, $answer['group']['openSpots']);
        $group->update(['maximum_members' => 3]);
        $this->assertSame([], $this->ids());
    }

    // ---------- Private facts ----------

    public function test_hidden_favorites_and_home_city_never_show_in_reasons_or_score(): void
    {
        $this->plan($this->me, $this->show);
        $this->likes($this->me, ['Bright Mornings', 'Velvet Static']);
        $member = $this->person();
        $this->likes($member, ['Velvet Static']);
        $this->group($this->show, $member);
        $open = $this->ask()->json(0);
        $this->assertContains(['kind' => 'same_city', 'city' => 'Lisbon'], $open['reasons']);

        $this->likes($twin = $this->person(), ['Velvet Static', 'Bright Mornings']);
        $member->update(['settings' => ['privacy' => ['showFavoriteArtists' => false, 'showHomeCity' => false]]]);
        $hidden = $this->ask()->json(0);
        $this->assertSame([['kind' => 'shared_language', 'language' => 'en']], $hidden['reasons']);
        $this->assertStringNotContainsString('Velvet Static', json_encode($hidden));

        // Asking again as someone with other tastes and another city gives the same score, so nothing can be tried out.
        $stranger = $this->person();
        $this->likes($stranger, ['Quiet Harbor']);
        $this->plan($stranger, $this->show, ['origin_city' => 'Osaka', 'origin_country' => 'JP']);
        $this->assertSame($hidden['score'], $this->ask($stranger)->json('0.score'));
        $this->plan($twin, $this->show);
        $this->assertSame($hidden['score'], $this->ask($twin)->json('0.score'));
    }

    public function test_where_someone_travels_from_counts_only_when_their_profile_says_it(): void
    {
        $this->plan($this->me, $this->show);
        $member = $this->person();
        $theirs = $this->plan($member, $this->show, ['origin_city' => ' LISBON']);
        $this->group($this->show, $member);
        $reasons = function (string $city, ?string $country): array {
            DB::table('plans')->where('user_id', $this->me->id)->update(['origin_city' => $city, 'origin_country' => $country]);

            return [$this->ask()->json('0.score'), array_filter($this->ask()->json('0.reasons'), fn (array $r): bool => in_array($r['kind'], ['same_city', 'same_country'], true))];
        };
        $this->assertSame([['kind' => 'same_city', 'city' => 'Lisbon']], $reasons('Lisbon', 'PT')[1]);
        // From another city than on their profile: whoever tries that one learns nothing, not even from the score.
        $theirs->update(['origin_city' => 'Porto']);
        $wrong = $reasons('Faro', 'PT');
        $this->assertSame([], $wrong[1]);
        $this->assertSame($wrong, $reasons('Porto', 'PT'));
        $theirs->update(['origin_city' => 'Osaka', 'origin_country' => 'JP']);
        $wrong = $reasons('Faro', 'PT');
        $this->assertSame($wrong, $reasons('Osaka', 'JP'));
        $this->assertSame($wrong, $reasons('Lisbon', 'PT'));
    }

    public function test_trying_sections_does_not_find_where_a_member_sits(): void
    {
        $this->plan($this->me, $this->show);
        [$host, $member] = User::factory()->count(2)->create();
        $this->plan($host, $this->show, ['ticket_section' => 'B 17']);
        $this->group($this->show, $host, [$member]);
        $seen = [];
        foreach (['A 1', 'B 17', 'B 18', null] as $section) {
            DB::table('plans')->where('user_id', $this->me->id)->update(['ticket_section' => $section]);
            $answer = $this->ask()->assertOk()->json(0);
            $seen[] = [$answer['score'], $answer['reasons']];
        }
        $this->assertSame(array_fill(0, 4, $seen[0]), $seen);
    }

    public function test_my_own_privacy_choices_do_not_change_what_i_see(): void
    {
        $this->plan($this->me, $this->show);
        $this->likes($this->me, ['Velvet Static']);
        $this->likes($member = $this->person(), ['Velvet Static']);
        $this->group($this->show, $member);
        $before = $this->ask()->json();
        $this->me->update(['settings' => ['privacy' => ['showFavoriteArtists' => false, 'showHomeCity' => false, 'showPhoto' => false]]]);
        $this->assertSame($before, $this->ask()->json());
    }

    public function test_the_answer_has_no_private_field(): void
    {
        $this->plan($this->me, $this->show, ['budget_minor' => 51234, 'budget_currency' => 'USD']);
        $member = $this->person(['gender' => 'nonbinary', 'birth_date' => '1991-02-03', 'email' => 'secret@example.com']);
        $this->plan($member, $this->show, ['budget_minor' => 51111, 'budget_currency' => 'USD', 'origin_city' => 'Porto', 'ticket_section' => 'Row 7']);
        $this->group($this->show, $member);
        $text = $this->ask()->assertOk()->getContent();
        foreach (['nonbinary', '1991', 'secret@', '51234', '51111', 'USD', 'Porto', 'Row 7', 'birth', 'gender', 'ageM', 'budgetM', 'suspended'] as $private) {
            $this->assertStringNotContainsString($private, $text);
        }
    }

    // ---------- Size ----------

    public function test_at_most_fifty_groups_in_a_fixed_number_of_queries(): void
    {
        $this->plan($this->me, $this->show);
        $add = function (int $count): void {
            for ($i = 0; $i < $count; $i++) {
                $this->group($this->show, $this->person(), [$this->person()]);
            }
        };
        $count = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            app(Suggestions::class)->for($this->me, $this->show->id);

            return count(DB::getQueryLog());
        };
        $add(2);
        $few = $count();
        $add(Suggestions::MOST);
        $this->assertSame($few, $count());
        $this->ask()->assertOk()->assertJsonCount(Suggestions::MOST);
    }

    public function test_only_so_many_groups_are_compared_and_none_that_cannot_be_suggested_takes_a_turn(): void
    {
        config(['fanvoy.matching.compared_groups' => 3]);
        $this->plan($this->me, $this->show, ['needs' => ['room'], 'room_type' => 'own_bed', 'room_gender' => 'any', 'age_max' => 24]);
        $host = User::factory()->aged(20)->create();
        $this->plan($host, $this->show, ['needs' => ['room'], 'room_type' => 'own_bed', 'room_gender' => 'any']);
        $fits = $this->group($this->show, $host);
        for ($i = 0; $i < 40; $i++) {
            $this->group($this->show, $this->person());
        }
        // Everyone else is too old, or needs no room: neither pushes the only fitting group out.
        DB::table('plans')->where('user_id', '<>', $this->me->id)->update(['needs' => '["room"]', 'room_type' => 'own_bed', 'room_gender' => 'any']);
        $this->assertSame([$fits->id], $this->ids());
        DB::table('plans')->whereNotIn('user_id', [$this->me->id, $host->id])->update(['needs' => '["company"]', 'room_type' => null, 'room_gender' => null]);
        DB::table('plans')->where('user_id', $this->me->id)->update(['age_max' => 99]);
        $this->assertSame([$fits->id], $this->ids());

        DB::table('plans')->where('user_id', $this->me->id)->update(['needs' => '["company"]']);
        $first = $this->plansRead();
        $this->assertCount(3, $first);
        $this->assertSame($first, $this->plansRead());
        // Tomorrow others get their turn.
        $this->travel(1)->days();
        $this->assertNotSame($first, $this->plansRead());
    }

    /** @return list<string> whose plans were read to compare the groups */
    private function plansRead(): array
    {
        $read = [];
        Plan::retrieved(function (Plan $plan) use (&$read): void {
            if ($plan->user_id !== $this->me->id) {
                $read[$plan->user_id] = true;
            }
        });
        app(Suggestions::class)->for($this->me, $this->show->id);
        ksort($read);

        return array_keys($read);
    }

    public function test_asking_again_and_again_has_to_wait(): void
    {
        $this->plan($this->me, $this->show);
        for ($i = 0; $i < 15; $i++) {
            $this->ask()->assertOk();
        }
        $this->assertCode('too_many_attempts', $this->ask()->assertStatus(429));
        // Everyone has their own turns.
        $this->plan($other = $this->person(), $this->show);
        $this->ask($other)->assertOk();
        $this->travel(61)->seconds();
        $this->ask()->assertOk();
    }

    public function test_age_is_counted_on_the_day_of_asking(): void
    {
        $this->travelTo('2026-05-01T12:00:00Z');
        $this->show->update(['starts_at' => '2026-09-01T18:00:00Z', 'ends_at' => '2026-09-01T21:00:00Z']);
        $this->me->update(['birth_date' => '1996-05-02']);
        $this->plan($this->me, $this->show);
        $host = $this->person();
        $this->plan($host, $this->show, ['age_min' => 30, 'arrival_date' => Iso::date(now()), 'departure_date' => Iso::date(now())]);
        $group = $this->group($this->show, $host);
        $this->assertSame([], $this->ids());
        $this->travelTo('2026-05-02T00:00:01Z');
        $this->assertSame([$group->id], $this->ids());
    }
}
