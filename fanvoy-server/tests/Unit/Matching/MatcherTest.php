<?php

declare(strict_types=1);

namespace Tests\Unit\Matching;

use App\Domain\Matching\Candidate;
use App\Domain\Matching\Context;
use App\Domain\Matching\Estimate;
use App\Domain\Matching\Js;
use App\Domain\Matching\Matcher;
use App\Domain\Matching\Person;
use App\Domain\Matching\Ranked;
use PHPUnit\Framework\TestCase;

/** The rules in words. That every number agrees with the app is the job of ParityTest. */
class MatcherTest extends TestCase
{
    private function person(string $id, mixed ...$changes): Person
    {
        return new Person(...[
            'id' => $id, 'birthDate' => '1997-06-15', 'gender' => null, 'style' => 'front', 'languages' => ['en'],
            'favoriteArtistIds' => ['a', 'b', 'c'], 'originCity' => 'Manila', 'originCountry' => 'PH', 'ticketSection' => 'Floor',
            'budgetMinor' => 50000, 'budgetCurrency' => 'USD', 'needs' => ['company'], 'roomType' => null, 'roomGender' => null,
            'ageMin' => 18, 'ageMax' => 99, ...$changes,
        ]);
    }

    /** @param  list<Person>  $members */
    private function group(string $id, array $members, mixed ...$changes): Candidate
    {
        return new Candidate(...['groupId' => $id, 'concertId' => 'show', 'status' => 'forming', 'maximumMembers' => 6, 'createdAt' => 0, 'members' => $members, ...$changes]);
    }

    /**
     * @param  list<Candidate>  $groups
     * @return list<Ranked>
     */
    private function rank(Person $me, array $groups, string $today = '2027-01-01', array $blocked = [], array $removed = []): array
    {
        $rules = require __DIR__.'/../../../config/fanvoy.php';
        $artists = [
            'a' => ['name' => 'Artist a', 'genres' => ['pop']], 'b' => ['name' => 'Artist b', 'genres' => ['rock']],
            'c' => ['name' => 'Artist c', 'genres' => ['jazz']], 'f' => ['name' => 'Artist f', 'genres' => ['rock', 'jazz', 'pop']],
        ];

        return (new Matcher($rules['matching'], $rules['groups']['maximum_members']))
            ->rank($me, $groups, new Context('show', $today, $blocked, $removed, $artists));
    }

    /** For a group of three who all give these answers: the ticket section only counts from three members. */
    private function score(Person $me, Person $member): int
    {
        return $this->rank($me, [$this->group('g', $this->three($member))])[0]->score;
    }

    /** @return list<Person> */
    private function three(Person $one): array
    {
        return array_map(fn (string $n): Person => new Person(...[...get_object_vars($one), 'id' => $one->id.$n]), ['', '2', '3']);
    }

    public function test_weights_add_up_to_100(): void
    {
        $this->assertSame(100, array_sum((require __DIR__.'/../../../config/fanvoy.php')['matching']['weights']));
    }

    public function test_the_same_answers_give_100_and_three_reasons(): void
    {
        $this->assertEquals([new Ranked('g', 100, true, [
            ['kind' => 'same_city', 'city' => 'Manila'], ['kind' => 'similar_budget'], ['kind' => 'same_section', 'section' => 'Floor'],
        ])], $this->rank($this->person('me'), [$this->group('g', $this->three($this->person('p')))]));
    }

    public function test_opposite_answers_give_only_half_of_the_section_and_no_answers_give_half(): void
    {
        $opposite = $this->person('p', languages: ['ja'], style: 'back', favoriteArtistIds: ['x'], ticketSection: 'Balcony', originCity: 'Tokyo', originCountry: 'JP', budgetMinor: 500000);
        $silent = $this->person('p', languages: [], style: null, favoriteArtistIds: [], ticketSection: null, originCity: 'Lyon', originCountry: null, budgetMinor: null, budgetCurrency: null);
        $this->assertEquals([new Ranked('g', 8, false, [])], $this->rank($this->person('me'), [$this->group('g', [$opposite])]));
        $this->assertEquals([new Ranked('g', 50, true, [])], $this->rank($this->person('me'), [$this->group('g', [$silent])]));
    }

    public function test_a_section_that_fewer_than_two_of_three_members_share_is_never_told(): void
    {
        $seen = fn (?string $mine, ?string ...$sections): array => $this->rank($this->person('me', ticketSection: $mine), [
            $this->group('g', array_map(fn (int $i): Person => $this->person("p{$i}", ticketSection: $sections[$i]), array_keys($sections))),
        ]);
        $reason = ['kind' => 'same_section', 'section' => 'Floor'];
        [$told] = $seen('Floor', 'fl oor', 'FLOOR', 'Balcony');
        $this->assertSame(100, $told->score);
        $this->assertContains($reason, $told->reasons);
        // The same answer whether it is right for one member, for none, or was never given.
        $untold = $seen('Floor', 'Balcony', 'Row 1', null);
        $this->assertSame(93, $untold[0]->score);
        $this->assertNotContains($reason, $untold[0]->reasons);
        foreach ([['Floor', 'Floor', 'Balcony', null], ['Floor', 'Floor'], ['Floor', 'Floor', 'Floor'], ['Floor', 'Row 1', 'Row 2'], [null, null, null, null], [' ', ' ', '', null]] as $case) {
            $this->assertEquals($untold, $seen(...$case));
        }
    }

    public function test_groups_that_are_never_suggested(): void
    {
        $me = $this->person('me');
        $p = $this->person('p');
        $this->assertSame([], $this->rank($me, [
            $this->group('other', [$p], concertId: 'other'), $this->group('full', [$p], status: 'full'), $this->group('closed', [$p], status: 'closed'),
            $this->group('late', [$p, $this->person('q')], maximumMembers: 2), $this->group('empty', []), $this->group('mine', [$p, $me]),
            $this->group('removed', [$p]), $this->group('blocked', [$p, $this->person('enemy')]),
        ], blocked: ['enemy'], removed: ['removed']));
    }

    public function test_age_limits_work_both_ways_on_the_given_day(): void
    {
        $fits = fn (Person $me, Person $member, string $today): bool => $this->rank($me, [$this->group('g', [$member])], $today) !== [];
        $turns30 = ['birthDate' => '1997-01-02'];
        $wants30 = ['ageMin' => 30, 'ageMax' => 40, 'birthDate' => '1990-01-01'];
        foreach (['2027-01-01' => false, '2027-01-02' => true] as $today => $expected) {
            $this->assertSame($expected, $fits($this->person('me', ...$turns30), $this->person('p', ...$wants30), $today));
            $this->assertSame($expected, $fits($this->person('me', ...$wants30), $this->person('p', ...$turns30), $today));
        }
        // Born on 29 February: a year older on 1 March.
        $leap = $this->person('me', birthDate: '1996-02-29');
        $this->assertFalse($fits($leap, $this->person('p', ageMin: 31), '2027-02-28'));
        $this->assertTrue($fits($leap, $this->person('p', ageMin: 31), '2027-03-01'));
    }

    public function test_same_gender_rooms_need_two_given_and_equal_answers(): void
    {
        $sleeper = fn (string $id, string $choice, ?string $gender, string $type = 'own_bed'): Person => $this->person($id, needs: ['room'], roomType: $type, roomGender: $choice, gender: $gender);
        $fits = fn (Person $me, Person ...$members): bool => $this->rank($me, [$this->group('g', $members)]) !== [];
        $this->assertTrue($fits($sleeper('me', 'same_only', 'woman'), $this->person('p'), $sleeper('q', 'any', 'woman')));
        $this->assertFalse($fits($sleeper('me', 'same_only', 'woman'), $sleeper('p', 'any', 'man')));
        $this->assertFalse($fits($sleeper('me', 'any', null), $sleeper('p', 'same_only', 'woman')));
        $this->assertFalse($fits($sleeper('me', 'same_only', null), $sleeper('p', 'same_only', null)));
        $this->assertFalse($fits($sleeper('me', 'any', null), $this->person('p')));
        $this->assertTrue($fits($sleeper('me', 'same_only', 'man', 'own_room'), $this->person('p')));
    }

    public function test_budgets_compare_by_value_and_the_same_from_both_sides(): void
    {
        $pays = fn (int $minor, string $currency): Person => $this->person("{$minor}{$currency}", budgetMinor: $minor, budgetCurrency: $currency);
        $this->assertSame(100, $this->score($pays(50000, 'USD'), $pays(75000, 'JPY')));
        $this->assertSame(80, $this->score($pays(50000, 'USD'), $pays(500, 'JPY')));
        $this->assertSame(90, $this->score($pays(50000, 'USD'), $pays(50000, 'CHF')));
        $this->assertSame(100, $this->score($pays(0, 'USD'), $pays(0, 'EUR')));
        // 330.00 to 469.99 is one step, and only steps are compared.
        $this->assertSame(100, $this->score($pays(33000, 'EUR'), $pays(46999, 'EUR')));
        $this->assertSame(93, $this->score($pays(46999, 'EUR'), $pays(47000, 'EUR')));
        // One yen is 0.67 cents. Both sides round it in dollars.
        $this->assertSame($this->score($pays(1, 'JPY'), $pays(2, 'EUR')), $this->score($pays(2, 'EUR'), $pays(1, 'JPY')));
        $this->assertSame(1.0, Estimate::convert(1, 'JPY', 'USD'));
        $this->assertSame(153500.0, Estimate::convert(50000, 'USD', 'KWD'));
        $this->assertNull(Estimate::convert(1, 'CHF', 'USD'));
    }

    public function test_ties_go_to_fewer_places_then_age_then_id(): void
    {
        $result = $this->rank($this->person('me'), [
            $this->group('z', [$this->person('1')], createdAt: 2), $this->group('b', [$this->person('2')], createdAt: 3),
            $this->group('a', [$this->person('3')], createdAt: 3), $this->group('small', [$this->person('4')], createdAt: 9, maximumMembers: 3),
        ]);
        $this->assertSame(['small', 'z', 'a', 'b'], array_column($result, 'groupId'));
    }

    public function test_numbers_and_spaces_work_as_in_javascript(): void
    {
        $this->assertSame(0.0, Js::round(0.49999999999999994));
        $this->assertSame(3.0, Js::round(2.5));
        $this->assertSame('a b', Js::squish("\u{FEFF} a\u{2028}\t b\u{A0}"));
        $this->assertSame('ab', Js::withoutSpaces(" a\u{3000}b "));
    }

    public function test_reasons_never_carry_a_private_fact(): void
    {
        $secret = ['gender' => 'nonbinary', 'birthDate' => '1991-02-03', 'budgetMinor' => 51234];
        $text = json_encode($this->rank($this->person('me', ...$secret), [$this->group('g', [$this->person('p', ...$secret)])]), JSON_THROW_ON_ERROR);
        foreach (['nonbinary', '1991', '51234', '512', 'USD', 'birth', 'gender', '35'] as $hidden) {
            $this->assertStringNotContainsString($hidden, $text);
        }
    }
}
