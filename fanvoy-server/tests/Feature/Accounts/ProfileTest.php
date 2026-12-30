<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\ProfileRules;
use App\Events\Changed;
use App\Models\Artist;
use App\Models\IdentityCheck;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProfileTest extends TestCase
{
    private function input(array $change = []): array
    {
        return [
            'displayName' => ' Mira ', 'birthDate' => '1999-05-04', 'homeCity' => 'Lisbon', 'homeCountry' => 'PT', 'languages' => ['en', 'pt'],
            'bio' => '', 'style' => 'front', 'favoriteArtistIds' => [], 'gender' => null, ...$change,
        ];
    }

    public function test_a_profile_is_saved_and_answered_in_the_shape_of_the_contract(): void
    {
        [$a, $b] = [Artist::query()->create(['name' => 'Zed']), Artist::query()->create(['name' => 'Alba'])];
        $me = User::factory()->withoutProfile()->create();
        $this->assertSame('null', $this->api($me, 'GET', '/profile')->assertOk()->getContent());

        $gone = (string) Str::uuid();
        $answer = $this->api($me, 'PUT', '/profile', $this->input([
            'favoriteArtistIds' => [$a->id, strtoupper($b->id), $a->id, $gone], 'languages' => ['pt', 'en', 'pt'], 'bio' => "One\r\n\u{202E}two ",
            'photoUri' => 'file:///x.jpg', 'verification' => 'provider', 'id' => $gone, 'email' => 'x@example.com',
        ]))->assertOk();
        $fresh = $me->refresh();
        $answer->assertExactJson([
            'id' => $me->id, 'displayName' => 'Mira', 'birthDate' => '1999-05-04', 'homeCity' => 'Lisbon', 'homeCountry' => 'PT',
            'languages' => ['pt', 'en'], 'photoUri' => null, 'bio' => "One\ntwo", 'style' => 'front', 'favoriteArtistIds' => [$a->id, $b->id],
            'gender' => null, 'verification' => 'none', 'createdAt' => $answer->json('createdAt'), 'updatedAt' => $answer->json('updatedAt'),
        ]);
        $this->assertNotSame('x@example.com', $fresh->email);
        $this->api($me, 'GET', '/profile')->assertExactJson($answer->json());

        $this->api($me, 'PUT', '/profile', $this->input(['favoriteArtistIds' => [$b->id], 'homeCountry' => null, 'style' => null, 'gender' => 'woman']))
            ->assertJsonPath('favoriteArtistIds', [$b->id])->assertJsonPath('homeCountry', null)->assertJsonPath('gender', 'woman');
    }

    public function test_bad_input_stores_nothing(): void
    {
        $me = User::factory()->withoutProfile()->create();
        $bad = [
            ['displayName' => ''], ['displayName' => '   '], ['displayName' => "\u{200B}"], ['displayName' => str_repeat('a', 61)], ['displayName' => ['a']], ['displayName' => null],
            ['displayName' => 'CHEAP TIX www.scam.com'], ['displayName' => 'tix.shop'], ['displayName' => '@cheap_tix'],
            ['birthDate' => '1999-02-29'], ['birthDate' => '1999-5-4'], ['birthDate' => '04.05.1999'], ['birthDate' => null], ['birthDate' => '0000-01-01'], ['birthDate' => 19990504], ['birthDate' => ['1999-05-04']],
            ['homeCity' => ''], ['homeCity' => str_repeat('a', 81)],
            ['homeCountry' => 'XX'], ['homeCountry' => 'pt'], ['homeCountry' => 'PRT'], ['homeCountry' => 12],
            ['languages' => 'en'], ['languages' => ['x' => 'en']], ['languages' => [1]], ['languages' => ['<b>']], ['languages' => null],
            ['bio' => str_repeat('a', 201)], ['bio' => ['a']],
            ['style' => 'loud'], ['gender' => 'x'], ['gender' => ['woman']],
            ['favoriteArtistIds' => ['1']], ['favoriteArtistIds' => null], ['favoriteArtistIds' => [null]],
        ];
        $this->withoutMiddleware(ThrottleRequests::class);
        foreach ($bad as $change) {
            $answer = $this->api($me, 'PUT', '/profile', $this->input($change));
            $this->assertSame(['error' => ['code' => 'invalid']], $answer->json(), json_encode($change));
        }
        foreach (array_keys($this->input()) as $field) {
            $this->assertCode('invalid', $this->api($me, 'PUT', '/profile', array_diff_key($this->input(), [$field => 1])));
        }
        $this->assertFalse($me->refresh()->hasProfile());
        $this->assertNull($me->display_name);
    }

    public function test_under_18_stores_nothing(): void
    {
        $this->travelTo('2027-03-01 12:00:00');
        foreach (['2009-03-02', '2020-01-01', '2030-01-01'] as $date) {
            $me = User::factory()->withoutProfile()->create();
            $this->assertCode('underage', $this->api($me, 'PUT', '/profile', $this->input(['birthDate' => $date]))->assertStatus(422));
            $this->assertNull($me->refresh()->birth_date);
            $this->assertNull($me->display_name);
            $this->assertFalse($me->hasProfile());
        }
        $me = User::factory()->withoutProfile()->create();
        $this->api($me, 'PUT', '/profile', $this->input(['birthDate' => '2009-03-01']))->assertOk();
        // The same on an edit, and the old profile stays.
        $this->assertCode('underage', $this->api($me, 'PUT', '/profile', $this->input(['birthDate' => '2009-03-02', 'displayName' => 'Other'])));
        $this->assertSame('Mira', $me->refresh()->display_name);
    }

    public function test_after_an_answer_under_18_another_date_does_not_help_for_a_day(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('photos/kid.jpg', 'x');
        Storage::disk('local')->put('photos/adult.jpg', 'x');
        $kid = User::factory()->withoutProfile()->create(['photo_path' => 'photos/kid.jpg']);
        $young = $this->input(['birthDate' => now()->subYears(15)->toDateString()]);
        $this->assertCode('underage', $this->api($kid, 'PUT', '/profile', $young));
        $this->assertNull($kid->refresh()->photo_path);
        Storage::disk('local')->assertMissing('photos/kid.jpg');
        $until = $kid->profile_refused_until;

        $this->travel(23)->hours();
        $this->assertCode('underage', $this->api($kid, 'PUT', '/profile', $this->input()));
        $this->assertCode('underage', $this->api($kid, 'PUT', '/profile', $young));
        $image = imagecreatetruecolor(4, 4);
        ob_start();
        imagejpeg($image);
        $this->app['auth']->forgetGuards();
        $this->withToken($kid->createToken('t')->plainTextToken)->post('/api/v1/profile/photo', ['photo' => UploadedFile::fake()->createWithContent('a.jpg', (string) ob_get_clean())])
            ->assertStatus(422)->assertJsonPath('error.code', 'underage');
        // Trying again does not make it longer.
        $this->assertTrue($until->equalTo($kid->refresh()->profile_refused_until));
        $this->travel(61)->minutes();
        $this->api($kid, 'PUT', '/profile', $this->input())->assertOk();
        $this->assertNull($kid->refresh()->profile_refused_until);

        // Someone with a profile keeps it, with the photo.
        $adult = User::factory()->create(['photo_path' => 'photos/adult.jpg']);
        $this->assertCode('underage', $this->api($adult, 'PUT', '/profile', $young));
        $this->assertSame('photos/adult.jpg', $adult->refresh()->photo_path);
        $this->assertCode('underage', $this->api($adult, 'PUT', '/profile', $this->input()));
    }

    public function test_age_and_the_29th_of_february(): void
    {
        $this->assertSame(17, ProfileRules::ageOn('2008-02-29', '2026-02-28'));
        $this->assertSame(18, ProfileRules::ageOn('2008-02-29', '2026-03-01'));
        $this->assertSame(20, ProfileRules::ageOn('2008-02-29', '2028-02-29'));
    }

    public function test_a_new_birth_date_ends_a_check_made_for_the_old_one(): void
    {
        $me = User::factory()->create(['verification' => 'provider', 'birth_date' => '1999-05-04']);
        $check = IdentityCheck::query()->create(['user_id' => $me->id, 'provider' => 'x', 'reference' => 'r', 'status' => 'pending']);
        $this->api($me, 'PUT', '/profile', $this->input())->assertJsonPath('verification', 'provider');
        $this->assertSame('pending', $check->refresh()->status);
        $this->api($me, 'PUT', '/profile', $this->input(['birthDate' => '1999-05-05']))->assertJsonPath('verification', 'none');
        $this->assertSame('cancelled', $check->refresh()->status);
    }

    public function test_people_in_the_same_group_are_told(): void
    {
        [$me, $friend, $stranger, $asked] = User::factory()->count(4)->create(['birth_date' => '1999-05-04']);
        $this->group($this->concert(), $friend, [$me]);
        $this->membership($this->group($this->concert(), $asked), $me, 'requested');
        Event::fake([Changed::class]);
        $this->api($me, 'PUT', '/profile', $this->input())->assertOk();
        Event::assertDispatched(Changed::class, function (Changed $e) use ($me, $friend, $asked): bool {
            $this->assertEqualsCanonicalizing([$me->id, $friend->id, $asked->id], $e->userIds);

            return $e->topics === ['profile'];
        });
    }

    public function test_guests_and_suspended_people(): void
    {
        foreach ([['GET', '/profile'], ['PUT', '/profile'], ['POST', '/profile/photo'], ['DELETE', '/profile/photo'], ['GET', '/users/'.Str::uuid()], ['POST', '/profile/verification'], ['GET', '/settings'], ['PUT', '/settings'], ['DELETE', '/auth/account']] as [$method, $path]) {
            $this->assertCode('not_signed_in', $this->api(null, $method, $path)->assertStatus(401));
            $this->assertCode('account_suspended', $this->api(User::factory()->create(['suspended_at' => now()]), $method, $path)->assertStatus(403));
        }
    }

    public function test_a_stranger_sees_only_what_is_public(): void
    {
        $artist = Artist::query()->create(['name' => 'Zed']);
        [$me, $other] = User::factory()->count(2)->create(['gender' => 'woman']);
        $other->favoriteArtists()->attach($artist);
        $answer = $this->api($me, 'GET', "/users/{$other->id}")->assertOk();
        $this->assertEqualsCanonicalizing(
            ['id', 'displayName', 'homeCity', 'homeCountry', 'languages', 'photoUri', 'bio', 'style', 'verification', 'favoriteArtistNames'],
            array_keys($answer->json()),
        );
        $answer->assertJsonPath('favoriteArtistNames', ['Zed']);
        $other->update(['settings' => ['privacy' => ['showHomeCity' => false, 'showFavoriteArtists' => false]]]);
        $this->api($me, 'GET', "/users/{$other->id}")->assertJsonPath('homeCity', '')->assertJsonPath('homeCountry', null)->assertJsonPath('favoriteArtistNames', []);
    }

    public function test_every_reason_for_not_showing_someone_looks_the_same(): void
    {
        $me = User::factory()->create();
        [$blocked, $blocker] = User::factory()->count(2)->create();
        $this->block($me, $blocked);
        $this->block($blocker, $me);
        $hidden = [$blocked->id, $blocker->id, User::factory()->withoutProfile()->create()->id, User::factory()->create(['suspended_at' => now()])->id, (string) Str::uuid(), '1', 'x%27', $me->email];
        foreach ($hidden as $id) {
            $this->assertCode('not_found', $this->api($me, 'GET', "/users/{$id}")->assertStatus(404));
        }
        $this->assertCode('profile_required', $this->api(User::factory()->withoutProfile()->create(), 'GET', "/users/{$me->id}"));
    }

    public function test_artists_that_nobody_checked_stay_out_of_the_list(): void
    {
        Artist::query()->create(['name' => 'Alone']);
        $this->concert([], 'Élan');
        $this->concert(['checked' => false], 'Unchecked');
        $this->concert(['removed_at' => now()], 'Removed');
        $this->concert(['checked' => false], 'Both');
        $this->concert([], 'Both');
        $answer = $this->api(null, 'GET', '/artists')->assertOk();
        $this->assertSame(['Alone', 'Both', 'Élan'], array_column($answer->json(), 'name'));
        $this->assertSame(['id', 'name', 'genres', 'createdAt', 'updatedAt'], array_keys($answer->json(0)));
    }
}
