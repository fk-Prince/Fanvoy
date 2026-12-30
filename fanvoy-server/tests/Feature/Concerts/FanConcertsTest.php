<?php

declare(strict_types=1);

namespace Tests\Feature\Concerts;

use App\Domain\Safety\ConcertReview;
use App\Models\Admin;
use App\Models\Artist;
use App\Models\Concert;
use App\Models\Plan;
use App\Models\Report;
use App\Models\User;
use App\Models\Venue;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;

class FanConcertsTest extends ConcertsTestCase
{
    private User $me;

    protected function setUp(): void
    {
        parent::setUp();
        $this->me = User::factory()->create();
    }

    public function test_a_new_concert_is_shown_to_everyone_at_once_without_saying_who_added_it(): void
    {
        $answer = $this->send($this->me)->assertOk()->json();
        $this->assertTrue($answer['isNew']);
        $concert = $answer['concert'];
        $this->assertSame(['Paper Lanterns', true, 'editable', ['ok' => true], '2027-05-20T20:30:00.000Z', '2027-05-20T23:30:00.000Z'],
            [$concert['name'], $concert['unchecked'], $concert['addedByMe'], $concert['joinable'], $concert['startsAt'], $concert['endsAt']]);

        $seen = $this->api(null, 'GET', "/concerts/{$concert['id']}")->assertOk();
        $this->assertNull($seen->json('addedByMe'));
        $this->assertTrue($seen->json('unchecked'));
        $this->assertStringNotContainsString($this->me->id, $seen->getContent());
        $this->assertContains($concert['id'], $this->find());
    }

    #[DataProvider('spots')]
    public function test_the_time_is_on_the_clock_where_the_pin_is(string $city, float $latitude, float $longitude, string $zone, string $startsAt): void
    {
        $concert = $this->add($this->me, ['city' => $city, 'pin' => ['latitude' => $latitude, 'longitude' => $longitude]]);
        $this->assertSame([$startsAt, $zone], [$concert['startsAt'], $concert['venue']['timeZone']]);
        $this->assertEquals([$latitude, $longitude], [$concert['venue']['latitude'], $concert['venue']['longitude']]);
        $this->assertContains($concert['id'], $this->find(['from' => '2027-05-20', 'to' => '2027-05-20']));
    }

    public static function spots(): array
    {
        return [
            ['Lisbon', 38.72, -9.14, 'Europe/Lisbon', '2027-05-20T20:30:00.000Z'],
            ['Tokyo', 35.68, 139.65, 'Asia/Tokyo', '2027-05-20T12:30:00.000Z'],
            ['Los Angeles', 34.05, -118.24, 'America/Los_Angeles', '2027-05-21T04:30:00.000Z'],
        ];
    }

    public function test_adding_and_changing_need_an_account_with_a_profile(): void
    {
        $id = $this->add($this->me)['id'];
        foreach ([
            'not_signed_in' => null, 'profile_required' => User::factory()->withoutProfile()->create(),
            'account_suspended' => User::factory()->create(['suspended_at' => now()]),
        ] as $code => $who) {
            $this->assertCode($code, $this->send($who, ['artist' => 'Other']));
            $this->assertCode($code, $this->change($who, $id, $this->input()));
        }
        $this->assertSame(8, Concert::query()->count());
    }

    #[DataProvider('badLinks')]
    public function test_it_refuses_the_link(string $link): void
    {
        $this->assertCode('invalid', $this->send($this->me, ['officialUrl' => $link])->assertStatus(422));
        $this->assertSame(7, Concert::query()->count());
    }

    public static function badLinks(): array
    {
        return array_map(fn (string $link): array => [$link], [
            'http://paperlanterns.example', 'paperlanterns.example', '', 'not a link', 'https://localhost', 'https://',
            'javascript:alert(1)', 'https://tickets.example@evil.example', 'https://name:secret@evil.example/tour', 'https://a.example/'.str_repeat('x', 500),
            // Addresses of machines instead of names, in every way browsers understand.
            'https://127.0.0.1', 'https://10.0.0.8/tour', 'https://127.1', 'https://2130706433', 'https://0x7f.0x0.0x0.0x1', 'https://0x7f000001',
            'https://[::1]/', 'https://[::ffff:10.0.0.1]', 'https://１２７.０.０.１', 'https://127。0。0。1', 'https://1.2.3.4.', 'https://%31%32%37.0.0.1',
            'https://app.localhost', 'https://printer.local/x', 'https://metadata.google.internal/', 'https://localhost.localdomain',
            // Addresses that look like another one.
            'https://good.example\\@evil.example', 'https://good.example\\evil', "https://good.example/\u{202E}moc", "https://go\u{200B}od.example",
            "https://good.example/\nx", 'https://good..example', 'https://.example.com', 'https://good.example:99999', 'https://good.example:', 'https:/good.example',
            // A Cyrillic letter among Latin ones, also typed as networks spell it, and a whole word that reads as "apple".
            "https://ticketm\u{0430}ster.com/x", 'https://'.idn_to_ascii("ticketm\u{0430}ster.com").'/x', "https://shop.ticketm\u{0430}ster.com",
            "https://\u{0430}\u{0440}\u{0440}\u{04CF}\u{0435}.com", "https://g\u{03BF}od.example", 'https://xn--zzzzzzzzzzzz.com',
            'https://-good.example', 'ftp://good.example', 'data:text/html,x',
        ]);
    }

    public function test_it_takes_other_real_links(): void
    {
        foreach ([
            'HTTPS://Tickets.Example/a?B=c#d' => 'https://tickets.example/a?B=c#d', ' https://münchen.example/ ' => 'https://xn--mnchen-3ya.example/',
            // Honest names in one alphabet, or in ones that are written together.
            'https://билеты.example/x' => 'https://xn--90aiim0b4c.example/x', 'https://東京live.example' => 'https://xn--live-4x5f052k.example',
            'https://концерт.рф' => 'https://xn--e1ajjdmmz.xn--p1ai', 'https://서울.example' => 'https://xn--2i4bq6h.example',
            'https://tickets.example:8443' => 'https://tickets.example:8443', 'https://a.example/x@y?z=@' => 'https://a.example/x@y?z=@',
            'https://a.example/my tour' => 'https://a.example/my%20tour',
        ] as $link => $stored) {
            $this->assertSame($stored, $this->add(User::factory()->create(), ['artist' => 'Act '.md5($link), 'officialUrl' => $link])['officialUrl']);
        }
    }

    #[DataProvider('badInput')]
    public function test_it_refuses(array $more): void
    {
        $this->assertCode('invalid', $this->send($this->me, $more)->assertStatus(422));
        $this->assertSame([7, 3, 2], [Concert::query()->count(), Venue::query()->count(), Artist::query()->count()]);
    }

    public static function badInput(): array
    {
        return [
            'no artist' => [['artist' => '  ']], 'a list as artist' => [['artist' => ['x']]], 'a long artist' => [['artist' => str_repeat('a', 81)]],
            'emoji count as two' => [['artist' => str_repeat('🎸', 41)]], 'an invisible artist' => [['artist' => "\u{200B}\u{0301}"]],
            'a hidden zero' => [['venue' => "Hall\0".'x']], 'an artist that unfolds' => [['artist' => str_repeat("\u{FDFA}", 20)]],
            'no venue' => [['venue' => null]], 'a long city' => [['city' => str_repeat('a', 81)]], 'a country name' => [['country' => 'Portugal']],
            'signs as country' => [['country' => '1!']],
            'no pin' => [['pin' => null]], 'text as pin' => [['pin' => ['latitude' => '38.72', 'longitude' => '-9.14']]],
            'a pin off the map' => [['pin' => ['latitude' => 90.1, 'longitude' => 0]]], 'half a pin' => [['pin' => ['latitude' => 1]]],
            'a date that has passed' => [['date' => '2027-03-13']], 'a date years away' => [['date' => '2030-01-01']],
            'a date that does not exist' => [['date' => '2027-02-30']], 'the date in another order' => [['date' => '20-05-2027']],
            'hour 24' => [['time' => ['hour' => 24, 'minute' => 0]]], 'half a minute' => [['time' => ['hour' => 20, 'minute' => 0.5]]], 'no time' => [['time' => 20]],
        ];
    }

    public function test_an_empty_or_broken_body_is_invalid(): void
    {
        $this->assertCode('invalid', $this->api($this->me, 'POST', '/concerts'));
        $token = $this->me->createToken('t')->plainTextToken;
        $broken = $this->call('POST', '/api/v1/concerts', [], [], [], ['HTTP_AUTHORIZATION' => "Bearer {$token}", 'CONTENT_TYPE' => 'application/json'], '{"artist":');
        $this->assertCode('invalid', $broken);
    }

    public function test_dates_reach_from_the_next_minute_to_two_years(): void
    {
        // It is 12:00 in Lisbon.
        $at = fn (string $date, int $hour, int $minute) => $this->send(User::factory()->create(), ['artist' => "{$date} {$hour}:{$minute}", 'date' => $date, 'time' => ['hour' => $hour, 'minute' => $minute]]);
        $this->assertCode('invalid', $at('2027-03-14', 12, 0));
        $at('2027-03-14', 12, 1)->assertOk();
        $at('2029-03-13', 20, 0)->assertOk();
        $this->assertCode('invalid', $at('2029-03-16', 20, 0));
    }

    public function test_only_the_fields_of_the_form_count(): void
    {
        $other = User::factory()->create();
        $id = $this->add($this->me, ['checked' => true, 'added_by' => $other->id, 'addedBy' => $other->id, 'title' => 'x', 'timeZone' => 'UTC', 'id' => $other->id, 'created_at' => '2020-01-01'])['id'];
        $concert = Concert::query()->findOrFail($id);
        $this->assertSame([false, $this->me->id, null, 'Europe/Lisbon'], [$concert->checked, $concert->added_by, $concert->title, $concert->venue->time_zone]);
        $this->assertTrue($concert->created_at->equalTo(now()));
    }

    public function test_each_person_can_add_three_in_24_hours(): void
    {
        foreach (['One', 'Two', 'Three'] as $artist) {
            $this->add($this->me, ['artist' => $artist]);
        }
        $this->assertCode('too_many_concerts', $this->send($this->me, ['artist' => 'Four'])->assertStatus(409));
        $this->assertNull(Artist::query()->firstWhere('name', 'Four'));
        // One that is already here is still shown, and does not count.
        $this->assertFalse($this->api($this->me, 'POST', '/concerts', $this->osaka())->assertOk()->json('isNew'));

        $this->assertSame('editable', $this->add(User::factory()->create(), ['artist' => 'Four'])['addedByMe']);
        // Neither changing one nor a moderator removing one makes room.
        $mine = Concert::query()->where('added_by', $this->me->id)->get();
        $this->change($this->me, $mine[0]->id, $this->input(['artist' => 'Changed']))->assertOk();
        $mine[1]->update(['removed_at' => now()]);
        $this->assertCode('too_many_concerts', $this->send($this->me, ['artist' => 'Five']));
        $this->travelTo(now()->addDay()->subMillisecond());
        $this->assertCode('too_many_concerts', $this->send($this->me, ['artist' => 'Five']));
        $this->travelTo(now()->addMilliseconds(2));
        $this->add($this->me, ['artist' => 'Five']);
    }

    public function test_requests_take_turns(): void
    {
        $this->add($this->me);
        // The test's own transaction is still open, so the lock is still held.
        $this->assertSame(1, DB::table('pg_locks')->where('locktype', 'advisory')->where('objid', 7_203_001)->whereRaw('pid = pg_backend_pid()')->count());
    }

    public function test_writing_is_limited_per_minute(): void
    {
        for ($i = 0; $i < 40; $i++) {
            $this->send($this->me, ['artist' => '']);
        }
        $this->assertCode('too_many_attempts', $this->send($this->me)->assertStatus(429));
        $this->send(User::factory()->create())->assertOk();
    }

    #[DataProvider('sameShow')]
    public function test_a_concert_that_is_here_comes_back(array $more): void
    {
        $answer = $this->api($this->me, 'POST', '/concerts', $this->osaka($more))->assertOk()->json();
        $this->assertSame([false, $this->shows['osaka']->id, false, null], [$answer['isNew'], $answer['concert']['id'], $answer['concert']['unchecked'], $answer['concert']['addedByMe']]);
        $this->assertSame(7, Concert::query()->count());
    }

    public static function sameShow(): array
    {
        return [
            'with the same details' => [[]],
            'written without accents' => [['artist' => ' luna vega ']],
            'by both artists' => [['artist' => 'Łuna Véga and Glass Tide']],
            'with another spelling of the city and a pin nearby' => [['city' => '大阪市', 'pin' => ['latitude' => 34.2, 'longitude' => 135.2]]],
            'with a pin far from the middle of the same city' => [['city' => 'OSAKA', 'pin' => ['latitude' => 34.7, 'longitude' => 135.5]]],
        ];
    }

    #[DataProvider('otherShow')]
    public function test_it_is_not_confused_with(array $more): void
    {
        $this->assertTrue($this->api($this->me, 'POST', '/concerts', $this->osaka($more))->assertOk()->json('isNew'));
    }

    public static function otherShow(): array
    {
        return [
            'another artist' => [['artist' => 'Night Ferry']], 'another date' => [['date' => '2027-04-11']],
            'another city' => [['city' => 'Tokyo', 'pin' => ['latitude' => 35.68, 'longitude' => 139.65]]],
        ];
    }

    public function test_a_festival_is_known_by_its_title(): void
    {
        $answer = $this->send($this->me, ['artist' => 'ete festival', 'city' => 'Malmo', 'date' => '2027-06-04', 'pin' => ['latitude' => 55.6, 'longitude' => 13]]);
        $this->assertSame($this->shows['festival']->id, $answer->json('concert.id'));
    }

    public function test_a_removed_concert_cannot_be_added_again_and_is_not_shown(): void
    {
        $id = $this->add($this->me)['id'];
        Concert::query()->findOrFail($id)->update(['removed_at' => now()]);
        foreach ([$this->me, User::factory()->create()] as $person) {
            $this->assertCode('concert_exists', $this->send($person)->assertStatus(409));
        }
        $this->assertCode('concert_locked', $this->change($this->me, $id, $this->input(['venue' => 'Red Hall'])));
    }

    #[DataProvider('disguises')]
    public function test_a_removed_or_reported_concert_does_not_come_back_in_disguise(string $artist): void
    {
        $first = User::factory()->create();
        $id = $this->add($first, ['artist' => 'Real Act'])['id'];
        User::factory()->count(3)->create()->each(fn (User $u) => $this->report($id, $u));
        $this->assertSame([false, $id], [$this->send($this->me, ['artist' => $artist])->assertOk()->json('isNew'), $this->send($this->me, ['artist' => $artist])->json('concert.id')]);

        Concert::query()->findOrFail($id)->update(['removed_at' => now()]);
        $this->assertCode('concert_exists', $this->send($this->me, ['artist' => $artist]));
        $this->assertCode('concert_exists', $this->send($this->me, ['artist' => $artist, 'city' => "Lisb\u{043E}n", 'pin' => ['latitude' => 39.5, 'longitude' => -8]]));
    }

    public static function disguises(): array
    {
        return [
            'a zero-width space' => ["Real\u{200B} Act"], 'a text direction' => ["\u{202E}Real Act"], 'a soft hyphen' => ["Re\u{00AD}al Act"],
            'a blank letter' => ["Real\u{3164} Act"], 'a variation mark' => ["Real\u{FE0F} Act"], 'a Cyrillic letter' => ["Re\u{0430}l Act"],
            'a capital I for an l' => ['ReaI Act'], 'a capital I and other capitals' => ['reaI ACT'], 'a one for an l' => ['Rea1 Act'],
            'other signs' => ['Real-Act!'], 'Cyrillic capitals' => ["RE\u{0410}L \u{0410}\u{0421}\u{0422}"],
        ];
    }

    public function test_honest_names_next_to_a_removed_one_are_fine(): void
    {
        foreach (['Moderat', 'DDT', '밤하늘 우체국'] as $i => $artist) {
            Concert::query()->findOrFail($this->add($this->me, ['artist' => $artist])['id'])->update(['removed_at' => now()]);
        }
        foreach (['Модерат', 'ДДТ', '밤하늘 극장', 'Кино', '月面ラジオ体操', 'فرقة'] as $artist) {
            $this->assertSame($artist, $this->add(User::factory()->create(), ['artist' => $artist])['name']);
        }
    }

    public function test_unseen_characters_are_not_stored_but_joined_letters_and_emoji_stay_whole(): void
    {
        $view = $this->add($this->me, ['artist' => "\u{202E}Real\u{200B} \u{2066}Act\u{FEFF}", 'venue' => "Blue\u{200D} Ha\u{00AD}ll", 'city' => "Lis\u{200E}bon"]);
        $this->assertSame(['Real Act', 'Blue Hall', 'Lisbon'], [$view['name'], $view['venue']['name'], $view['venue']['city']]);
        // A family emoji, a Persian and a Sinhala word that need their joiner.
        foreach (["\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}", "\u{2764}\u{FE0F}\u{200D}\u{1F525}", "می\u{200C}خواهم", "ශ\u{0DCA}\u{200D}ර\u{0DD3}"] as $name) {
            $this->assertSame($name, $this->add(User::factory()->create(), ['artist' => $name])['name']);
        }
        $this->assertContains($view['id'], $this->find(['query' => "real\u{200B} a\u{200D}ct"]));
    }

    /** What a moderator's yes does: it also closes the reports. */
    private function confirm(Concert $concert): void
    {
        $concert->update(['checked' => true]);
        Report::query()->where('target_id', $concert->id)->update(['status' => 'closed']);
    }

    public function test_three_reports_hide_it_and_pause_joining(): void
    {
        [$maya, $leo, $ines] = User::factory()->count(3)->create();
        $id = $this->add($this->me)['id'];
        $this->report($id, $maya, 3);
        $this->report($id, $leo);
        // Two people so far. The fan who added it does not count.
        $this->report($id, $this->me);
        $this->assertContains($id, $this->find());
        $this->assertSame(['ok' => true], $this->see($id)['joinable']);

        $this->report($id, $ines);
        $this->assertNotContains($id, $this->find());
        $this->assertNotContains('Lisbon', $this->api(null, 'GET', '/concerts/places')->json('cities'));
        $this->assertSame(['ok' => false, 'reason' => 'checking'], $this->see($id)['joinable']);
        $answer = $this->send($maya)->assertOk();
        $this->assertSame([false, $id], [$answer->json('isNew'), $answer->json('concert.id')]);
        $this->assertCode('concert_locked', $this->change($this->me, $id, $this->input(['venue' => 'Red Hall'])));

        // Its fan's account is gone: their own report has no person any more, and the others still count.
        Concert::query()->findOrFail($id)->update(['added_by' => null]);
        $this->assertSame('checking', $this->see($id)['joinable']['reason']);
        $this->confirm(Concert::query()->findOrFail($id));
        $this->assertContains($id, $this->find());
    }

    public function test_a_removed_or_reported_concert_leads_nobody_anywhere(): void
    {
        [$maya, $leo, $ines] = User::factory()->count(3)->create();
        $id = $this->add($this->me)['id'];
        $concert = Concert::query()->findOrFail($id);
        $group = $this->group($concert, $maya);
        $shown = fn (array $view): array => [$view['officialUrl'], $view['venue']['name']];
        $all = ['https://paperlanterns.example/tour', 'Blue Hall'];
        $this->assertSame($all, $shown($this->see($id)));

        foreach ([$maya, $leo, $ines] as $person) {
            $this->report($id, $person);
        }
        $this->assertSame($all, $shown($this->see($id, $this->me)));
        // The fan who added it is the only one, also when it was cancelled or is over.
        $check = function () use ($id, $maya, $group, $shown): void {
            $this->assertSame([null, ''], $shown($this->see($id)));
            $this->assertSame([null, ''], $shown($this->see($id, $maya)));
            $this->assertSame([null, ''], $shown($this->api($maya, 'GET', "/groups/{$group->id}")->assertOk()->json('concert')));
            $trips = $this->api($maya, 'GET', '/trips')->assertOk();
            $this->assertSame([null, ''], $shown($trips->json('0.concert')));
            $this->assertStringNotContainsString('paperlanterns', $trips->getContent());
        };
        $check();
        $this->assertSame([null, ''], $shown($this->send($maya)->assertOk()->json('concert')));
        $concert->update(['status' => 'cancelled']);
        $check();

        $concert->update(['status' => 'scheduled', 'removed_at' => now()]);
        $check();
        $view = $this->see($id, $this->me);
        $this->assertSame([null, ''], $shown($view));
        $this->assertSame(['cancelled', 'Paper Lanterns', 'Lisbon', ['ok' => false, 'reason' => 'cancelled']], [$view['status'], $view['name'], $view['venue']['city'], $view['joinable']]);

        $concert->update(['removed_at' => null]);
        $this->confirm($concert);
        $this->assertSame($all, $shown($this->see($id)));
    }

    public function test_the_same_people_cannot_close_it_again_after_an_answer(): void
    {
        $people = User::factory()->count(3)->create();
        $reportAll = fn (string $id) => $people->each(fn (User $u) => $this->report($id, $u));
        $isClosed = fn (string $id): bool => ! $this->see($id)['joinable']['ok'];
        $admin = Admin::query()->create(['name' => 'Mo', 'email' => 'mo@example.com', 'password' => 'a long test password']);
        $answer = function (string $id, string $action) use ($admin): void {
            $this->travel(1)->minutes();
            $concert = Concert::query()->with(['venue', 'artists'])->findOrFail($id);
            ConcertReview::decide($admin, $id, $action, 'It is real.', now(), ConcertReview::fingerprint($concert));
            $this->travel(1)->minutes();
        };

        foreach (['confirm', 'clear'] as $action) {
            $id = $this->add($this->me, ['artist' => "Act {$action}"])['id'];
            $reportAll($id);
            $this->assertTrue($isClosed($id));
            $answer($id, $action);
            $this->assertFalse($isClosed($id));

            // Their new reports are kept for the moderator, but close nothing, and neither do two new people with them.
            $reportAll($id);
            $this->assertFalse($isClosed($id));
            $this->assertContains($id, $this->find());
            $this->assertSame(3, Report::query()->where('target_id', $id)->where('status', 'received')->count());
            [$new, $second, $third] = User::factory()->count(3)->create();
            $this->report($id, $new);
            $this->report($id, $second);
            $this->assertFalse($isClosed($id));
            $this->report($id, $third);
            $this->assertTrue($isClosed($id));
        }

        // Saving the same again changes nothing. Another place is a new claim: what everyone reports from then on counts.
        $answer($id, 'clear');
        $body = $this->input(['artist' => 'Act clear']);
        $this->change($this->me, $id, $body)->assertOk();
        $reportAll($id);
        $this->assertFalse($isClosed($id));
        $this->change($this->me, $id, [...$body, 'venue' => 'Red Hall'])->assertOk();
        $this->assertFalse($isClosed($id));
        $this->travel(1)->minutes();
        $reportAll($id);
        $this->assertTrue($isClosed($id));
        $answer($id, 'clear');
        $reportAll($id);
        $this->assertFalse($isClosed($id));
    }

    public function test_reports_do_not_hide_a_checked_concert(): void
    {
        User::factory()->count(3)->create()->each(fn (User $u) => $this->report($this->shows['osaka']->id, $u));
        $this->assertContains('osaka', $this->find());
        $this->assertSame(['ok' => true], $this->see($this->shows['osaka']->id)['joinable']);
    }

    public function test_its_fan_can_change_it_and_nothing_old_stays(): void
    {
        $id = $this->add($this->me)['id'];
        $changed = $this->change($this->me, $id, $this->input([
            'artist' => 'Night Ferry', 'city' => 'Tokyo', 'country' => 'jp', 'pin' => ['latitude' => 35.68, 'longitude' => 139.65],
            'date' => '2027-05-21', 'officialUrl' => 'https://nightferry.example',
        ]))->assertOk()->json();
        $this->assertSame([$id, 'Night Ferry', '2027-05-21T12:30:00.000Z', '2027-05-21T15:30:00.000Z', 'Tokyo', 'JP', 'Asia/Tokyo', 'editable', 'https://nightferry.example'], [
            $changed['id'], $changed['name'], $changed['startsAt'], $changed['endsAt'], $changed['venue']['city'], $changed['venue']['country'],
            $changed['venue']['timeZone'], $changed['addedByMe'], $changed['officialUrl'],
        ]);
        $this->assertFalse(Artist::query()->where('name', 'Paper Lanterns')->exists());
        $this->assertFalse(Venue::query()->where('city', 'Lisbon')->exists());

        // The same details again are not a copy of itself, and an artist someone likes stays.
        $this->change($this->me, $id, $this->input(['artist' => 'Night Ferry']))->assertOk();
        $this->me->favoriteArtists()->attach(Artist::query()->firstWhere('name', 'Night Ferry')->id);
        $this->change($this->me, $id, $this->input(['artist' => 'Glass Tide']))->assertOk();
        $this->assertSame(['Glass Tide', 'Night Ferry', 'Łuna Véga'], Artist::query()->pluck('name')->sort()->values()->all());
    }

    public function test_it_is_locked_once_someone_else_is_involved(): void
    {
        $id = $this->add($this->me)['id'];
        $concert = Concert::query()->findOrFail($id);
        $change = fn () => $this->change($this->me, $id, $this->input(['venue' => 'Red Hall']));
        $this->plan($this->me, $concert);
        $this->assertSame('editable', $this->see($id, $this->me)['addedByMe']);

        $maya = User::factory()->create();
        $plan = $this->plan($maya, $concert);
        $this->assertSame('locked', $this->see($id, $this->me)['addedByMe']);
        $this->assertCode('concert_locked', $change());
        // Locked is said before bad input is looked at.
        $this->assertCode('concert_locked', $this->change($this->me, $id, []));
        $this->assertSame('Blue Hall', $this->see($id)['venue']['name']);
        $plan->update(['status' => 'withdrawn']);
        $this->assertSame('editable', $this->see($id, $this->me)['addedByMe']);

        $membership = $this->membership($this->group($concert, $this->me), $maya, 'requested');
        Plan::query()->where('user_id', $maya->id)->update(['status' => 'withdrawn']);
        $this->assertCode('concert_locked', $change());
        $membership->update(['status' => 'left']);
        $change()->assertOk();

        $concert->update(['checked' => true]);
        $this->assertSame('locked', $this->see($id, $this->me)['addedByMe']);
        $this->assertCode('concert_locked', $change());
    }

    public function test_other_people_cannot_change_it(): void
    {
        $id = $this->add($this->me)['id'];
        $stranger = User::factory()->create();
        $this->assertCode('not_allowed', $this->change($this->me, $this->shows['osaka']->id, $this->osaka())->assertStatus(403));
        $this->assertCode('not_allowed', $this->change($stranger, $id, $this->input(['venue' => 'Red Hall'])));
        $this->assertCode('not_allowed', $this->change($stranger, $id, []));
        foreach (['nothing', '018f0000-0000-7000-8000-000000000000'] as $unknown) {
            $this->assertCode('not_found', $this->change($this->me, $unknown, $this->input()));
        }
        // Concerts belong to everyone: a block changes nothing here, so it cannot be noticed here either.
        $before = $this->see($id, $stranger);
        $this->block($this->me, $stranger);
        $this->assertSame($before, $this->see($id, $stranger));
        $this->block($stranger, $this->me);
        $this->assertSame($before, $this->see($id, $stranger));
        $this->assertCode('not_allowed', $this->change($stranger, $id, $this->input()));
    }

    public function test_a_change_cannot_make_a_copy_or_break_a_rule(): void
    {
        $id = $this->add($this->me)['id'];
        $this->assertCode('concert_exists', $this->change($this->me, $id, $this->osaka()));
        $this->assertCode('invalid', $this->change($this->me, $id, $this->input(['officialUrl' => 'http://paperlanterns.example'])));
        $this->assertCode('invalid', $this->change($this->me, $id, $this->osaka(['date' => '2020-01-01'])));
        $this->shows['osaka']->update(['removed_at' => now()]);
        $this->assertCode('concert_exists', $this->change($this->me, $id, $this->osaka()));
        $this->assertSame('Blue Hall', $this->see($id)['venue']['name']);
        $this->assertSame('Paper Lanterns', $this->see($id)['name']);
    }
}
