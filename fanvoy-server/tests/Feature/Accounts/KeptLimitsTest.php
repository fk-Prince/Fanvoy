<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\Cleanup;
use App\Domain\Accounts\KeptLimits;
use App\Domain\Accounts\SignInCodeMail;
use App\Models\Group;
use App\Models\Membership;
use App\Models\User;
use App\Support\Limits;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Deleting the account and signing up again does not start limits anew. */
class KeptLimitsTest extends TestCase
{
    private const string EMAIL = 'fan@example.com';

    protected function setUp(): void
    {
        parent::setUp();
        // The cleanup runs here with a later clock, and would delete the photos and videos of the real server.
        Storage::fake('local');
        config(['fanvoy.account_deletion' => true]);
    }

    private function fan(array $fields = []): User
    {
        return User::factory()->create(['email' => self::EMAIL, 'gender' => null, ...$fields]);
    }

    private function deleteAccount(User $user): void
    {
        $this->api($user, 'DELETE', '/auth/account')->assertNoContent();
        $this->assertNull(User::query()->find($user->id));
    }

    /** Signs up again with the same address, through the front door. */
    private function signUp(string $email = self::EMAIL): User
    {
        Mail::fake();
        $this->withServerVariables(['REMOTE_ADDR' => '10.'.random_int(0, 255).'.'.random_int(0, 255).'.1']);
        $challenge = $this->api(null, 'POST', '/auth/email-code', ['email' => $email])->assertOk()->json('challenge');
        $code = Mail::sent(SignInCodeMail::class)->first()->code;
        $this->api(null, 'POST', '/auth/sign-up', ['email' => $email, 'password' => 'violet kettle 42', 'challenge' => $challenge, 'code' => $code])->assertOk();

        return User::query()->where('email', $email)->sole();
    }

    private function comeBack(User $user): User
    {
        $this->deleteAccount($user);
        $new = $this->signUp();
        $new->update(['display_name' => 'Fan', 'profile_completed_at' => now(), 'birth_date' => '1990-01-01', 'languages' => ['en']]);

        return $new;
    }

    private function profile(array $change = []): array
    {
        return ['displayName' => 'Fan', 'birthDate' => '1990-01-01', 'homeCity' => 'Lisbon', 'homeCountry' => 'PT', 'languages' => ['en'], 'bio' => '',
            'style' => null, 'favoriteArtistIds' => [], 'gender' => null, ...$change];
    }

    private function declined(Group $group, User $user): void
    {
        $this->membership($group, $user, 'requested')->update(['status' => 'declined', 'times_requested' => 1, 'times_declined' => 1, 'declined_at' => now()]);
    }

    private function ask(User $user, Group $group): TestResponse
    {
        return $this->api($user, 'POST', "/groups/{$group->id}/request", ['note' => 'Hi']);
    }

    public function test_the_wait_after_an_answer_under_18(): void
    {
        $kid = User::factory()->withoutProfile()->create(['email' => self::EMAIL]);
        $this->assertCode('underage', $this->api($kid, 'PUT', '/profile', $this->profile(['birthDate' => now()->subYears(15)->toDateString()])));
        $until = $kid->refresh()->profile_refused_until;
        for ($i = 0; $i < 2; $i++) {
            $this->travel(2)->hours();
            $this->deleteAccount($kid);
            $kid = $this->signUp();
            $this->assertCode('underage', $this->api($kid, 'PUT', '/profile', $this->profile()));
            $this->assertTrue($until->equalTo($kid->profile_refused_until));
        }
        $this->deleteAccount($kid);
        // Not longer than the wait itself, also when no cleanup ran.
        $this->travelTo($until->copy()->addSecond());
        $this->api($this->signUp(), 'PUT', '/profile', $this->profile())->assertOk();
    }

    public function test_what_groups_answered(): void
    {
        $concert = $this->concert();
        [$organizer, $strict] = User::factory()->count(2)->create();
        $group = $this->group($concert, $organizer);
        $removing = $this->group($concert, $strict);
        $answer = function (User $by, Group $of, User $me, bool $accept): void {
            $id = Membership::query()->where('group_id', $of->id)->where('user_id', $me->id)->value('id');
            $this->api($by, 'POST', "/groups/{$of->id}/requests/{$id}", ['accept' => $accept])->assertOk();
        };
        $me = $this->fan();
        $this->plan($me, $concert);
        $this->ask($me, $group)->assertOk();
        $answer($organizer, $group, $me, false);
        $this->ask($me, $removing)->assertOk();
        $answer($strict, $removing, $me, true);
        $this->api($strict, 'DELETE', "/groups/{$removing->id}/members/{$me->id}")->assertOk();

        $this->travel(1)->days();
        $me = $this->comeBack($me);
        $this->plan($me, $concert);
        $this->assertCode('removed_before', $this->ask($me, $removing));
        $this->assertEqualsWithDelta(6 * 86_400, $this->ask($me, $group)->assertStatus(429)->json('error.retryAfter'), 5);
        $this->api($me, 'GET', "/groups/{$group->id}")->assertOk()->assertJsonPath('viewer.kind', 'declined');
        // Nobody else sees anything of it.
        $this->assertCount(1, $this->api($organizer, 'GET', "/groups/{$group->id}")->json('members'));

        $this->travel(7)->days();
        $me = $this->comeBack($me);
        $this->plan($me, $concert);
        $this->ask($me, $group)->assertOk();
        $answer($organizer, $group, $me, false);
        $me = $this->comeBack($me);
        $this->travel(8)->days();
        $this->plan($me, $concert);
        $this->assertCode('removed_before', $this->ask($me, $group));

        // Until the concert is over.
        $this->deleteAccount($me);
        $this->travelTo($concert->ends_at->copy()->addSecond());
        app(Cleanup::class)->run();
        $this->assertDatabaseCount('kept_limits', 0);
    }

    public function test_asking_and_leaving_again_and_again_counts_too(): void
    {
        $concert = $this->concert();
        $group = $this->group($concert, User::factory()->create());
        $me = $this->fan();
        for ($i = 0; $i < 3; $i++) {
            $this->plan($me, $concert);
            $this->ask($me, $group)->assertOk();
            $me = $this->comeBack($me);
            $this->travel(61)->seconds();
        }
        $this->plan($me, $concert);
        $this->assertCode('removed_before', $this->ask($me, $group));
    }

    public function test_what_counts_per_day_and_month(): void
    {
        config(['fanvoy.groups.maximum_new_per_day' => 2]);
        $me = $this->fan();
        $make = function (User $me): TestResponse {
            $concert = $this->concert();
            $this->plan($me, $concert);

            return $this->api($me, 'POST', "/concerts/{$concert->id}/groups", ['name' => 'Fans', 'maximumMembers' => 4]);
        };
        $add = fn (User $me, string $artist): TestResponse => $this->api($me, 'POST', '/concerts', ['artist' => $artist, 'venue' => 'Hall', 'city' => 'Lisbon', 'country' => 'PT',
            'pin' => ['latitude' => 38.72, 'longitude' => -9.13], 'date' => now()->addDays(20)->format('Y-m-d'), 'time' => ['hour' => 20, 'minute' => 0], 'officialUrl' => 'https://band.example.com/tour']);
        $make($me)->assertOk();
        foreach (['Aaa', 'Bbb', 'Ccc'] as $artist) {
            $add($me, $artist)->assertOk();
        }
        foreach (['woman', 'man'] as $gender) {
            $this->api($me, 'PUT', '/profile', $this->profile(['birthDate' => $me->birth_date->format('Y-m-d'), 'gender' => $gender]))->assertOk();
        }

        $this->travel(1)->hours();
        $me = $this->comeBack($me);
        $make($me)->assertOk();
        $this->assertSame('too_many_attempts', $make($me)->json('error.code'));
        $this->assertCode('too_many_concerts', $add($me, 'Ddd'));
        $this->assertCode('too_many_changes', $this->api($me, 'PUT', '/profile', $this->profile(['gender' => 'woman'])));

        // A day after they were done, and not after the deletion.
        $this->travel(23)->hours();
        $this->travel(1)->minutes();
        $me = $this->comeBack($me);
        $add($me, 'Ddd')->assertOk();
        $make($me)->assertOk();
        // The third in 30 days, and then no more until the first of them is 30 days old.
        $this->api($me, 'PUT', '/profile', $this->profile(['gender' => 'woman']))->assertOk();
        $this->travel(2)->days();
        $me = $this->comeBack($me);
        $this->assertCode('too_many_changes', $this->api($me, 'PUT', '/profile', $this->profile(['gender' => 'woman'])));
    }

    public function test_photos_and_reports_go_on_counting(): void
    {
        $me = $this->fan();
        $this->assertSame([], Limits::running($me->id));
        RateLimiter::increment(md5('photospd:'.$me->id), 86_400, 29);
        RateLimiter::hit(md5('photosp:'.$me->id));
        $this->travel(2)->hours();
        $new = $this->comeBack($me);
        [[$key, $times, $end]] = Limits::running($new->id);
        $this->assertSame(['photospd:', 29], [$key, $times]);
        $this->assertEqualsWithDelta(22 * 3600, now()->diffInSeconds($end), 3);
        $this->assertSame([], Limits::running($me->id));
    }

    public function test_when_nothing_is_running_nothing_is_kept(): void
    {
        $me = $this->fan(['google_id' => 'g-1']);
        $over = $this->concert(['starts_at' => now()->subHours(5), 'ends_at' => now()->subHours(2)]);
        $this->declined($this->group($over, User::factory()->create()), $me);
        // Making a group and being in it is not a limit.
        $this->group($this->concert(), $me, [User::factory()->create()]);
        DB::table('answer_changes')->insert(['user_id' => $me->id, 'kind' => 'gender', 'created_at' => now()->subDays(31)]);
        DB::table('daily_actions')->insert(['user_id' => $me->id, 'kind' => 'group', 'created_at' => now()->subHours(25)]);
        $this->deleteAccount($me);
        $this->assertDatabaseCount('kept_limits', 0);
    }

    public function test_only_fingerprints_and_only_until_the_end(): void
    {
        $me = $this->fan(['google_id' => 'g-1', 'display_name' => 'Real Name', 'profile_refused_until' => now()->addHours(3)]);
        $this->declined($this->group($this->concert(), User::factory()->create()), $me);
        DB::table('answer_changes')->insert(['user_id' => $me->id, 'kind' => 'budget', 'created_at' => now()->subDays(10)]);
        $id = $me->id;
        $this->travel(1)->seconds();
        $this->deleteAccount($me);
        $rows = DB::table('kept_limits')->get();
        $this->assertCount(6, $rows);
        foreach ([self::EMAIL, 'g-1', $id, 'Real Name'] as $readable) {
            $this->assertStringNotContainsString($readable, $rows->toJson());
        }
        $start = now();
        foreach ([[$start->copy()->addHours(3), 4], [$start->copy()->addDays(20), 2], [$start->copy()->addDays(31), 0]] as [$end, $left]) {
            $this->travelTo($end);
            KeptLimits::erase();
            $this->assertDatabaseCount('kept_limits', $left);
        }
    }

    public function test_coming_back_with_one_sign_in_and_adding_the_other_counts_once(): void
    {
        $times = fn (User $user): int => DB::table('answer_changes')->where('user_id', $user->id)->count();
        $me = $this->fan(['google_id' => 'g-1']);
        foreach ([1, 2] as $day) {
            DB::table('answer_changes')->insert(['user_id' => $me->id, 'kind' => 'gender', 'created_at' => now()->subDays($day)]);
        }
        $this->deleteAccount($me);
        $new = $this->signUp();
        $this->assertSame(2, $times($new));
        DB::transaction(fn () => KeptLimits::restore($new, ['google' => 'g-1', 'email' => self::EMAIL]));
        $this->assertSame(2, $times($new));
        $this->assertDatabaseCount('kept_limits', 0);

        // The other sign-in does not open a second account without them.
        $this->deleteAccount($new);
        $new->google_id = 'g-1';
        $second = User::factory()->create(['email' => 'second@example.com']);
        DB::transaction(fn () => KeptLimits::restore($second, ['email' => self::EMAIL]));
        $this->assertSame(2, $times($second));
    }

    public function test_adding_the_sign_in_of_a_removed_person_to_another_account(): void
    {
        $concert = $this->concert();
        $group = $this->group($concert, User::factory()->create());
        $me = $this->fan();
        $this->membership($group, $me, 'removed');
        $this->deleteAccount($me);
        $other = User::factory()->create();
        $this->membership($group, $other, 'left');
        DB::transaction(fn () => KeptLimits::restore($other, ['email' => self::EMAIL]));
        $this->assertCode('removed_before', $this->ask($other, $group));
    }

    public function test_a_group_that_is_gone_is_no_problem(): void
    {
        $concert = $this->concert();
        $group = $this->group($concert, User::factory()->create());
        $me = $this->fan();
        $this->declined($group, $me);
        $this->deleteAccount($me);
        $group->delete();
        $this->assertSame(0, Membership::query()->where('user_id', $this->signUp()->id)->count());
    }
}
