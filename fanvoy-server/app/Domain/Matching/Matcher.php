<?php

declare(strict_types=1);

namespace App\Domain\Matching;

use Normalizer;

/**
 * A port of `domain/matching.ts` in the app, in the same order so that the two can be read side by side. The same people
 * always give the same result, in any input order. Groups that must not be suggested are removed first; the rest get
 * 0 to 100 points and reasons. `tests/Fixtures/matching` holds results of the TypeScript to compare with.
 */
final readonly class Matcher
{
    private const array FACTORS = ['travel', 'budget', 'section', 'music', 'style', 'language'];

    /** Ordered from the stage to the back of the room. */
    private const array STYLES = ['front', 'crowd', 'seated', 'back'];

    /**
     * @param  array<string, mixed>  $rules  `fanvoy.matching`
     * @param  int  $largestGroup  `fanvoy.groups.maximum_members`
     */
    public function __construct(private array $rules, private int $largestGroup) {}

    /**
     * Best first. Ties: fewest open spots, then the oldest group, then the id.
     *
     * @param  iterable<Candidate>  $candidates
     * @return list<Ranked>
     */
    public function rank(Person $viewer, iterable $candidates, Context $context): array
    {
        $entries = [];
        foreach ($candidates as $candidate) {
            if ($this->isAllowed($viewer, $candidate, $context)) {
                $entries[] = $this->evaluate($viewer, $candidate, $context->artists);
            }
        }
        usort($entries, fn (array $a, array $b): int => $b['exact'] <=> $a['exact'] ?: $a['spots'] <=> $b['spots']
            ?: $a['created'] <=> $b['created'] ?: strcmp($a['result']->groupId, $b['result']->groupId));

        return array_column($entries, 'result');
    }

    // ---------- Who is removed ----------

    private function openSpots(Candidate $candidate): int
    {
        return min($candidate->maximumMembers, $this->largestGroup) - count($candidate->members);
    }

    private function isAllowed(Person $viewer, Candidate $candidate, Context $context): bool
    {
        $members = $candidate->members;

        return $candidate->concertId === $context->concertId
            && ! in_array($candidate->status, ['full', 'closed'], true)
            // The stored status can lag behind, so the member count decides too. An empty group has nobody to match with.
            && $members !== [] && $this->openSpots($candidate) > 0
            && ! in_array($candidate->groupId, $context->removedGroupIds, true)
            && array_all($members, fn (Person $m): bool => $m->id !== $viewer->id)
            && array_all($members, fn (Person $m): bool => ! in_array($m->id, $context->blockedIds, true))
            && array_all($members, fn (Person $m): bool => self::acceptsAge($viewer, $m, $context->today) && self::acceptsAge($m, $viewer, $context->today))
            && (self::sharedRoomGender($viewer) === null || array_any($members, fn (Person $m): bool => self::canShareRoom($viewer, $m)));
    }

    private static function acceptsAge(Person $by, Person $other, string $today): bool
    {
        $age = self::ageOn($other->birthDate, $today);

        return $age >= $by->ageMin && $age <= $by->ageMax;
    }

    /** Full years. A 29 February birthday counts from 1 March. */
    private static function ageOn(string $birthDate, string $today): int
    {
        $years = (int) substr($today, 0, 4) - (int) substr($birthDate, 0, 4);

        return strcmp(substr($today, 5), substr($birthDate, 5)) >= 0 ? $years : $years - 1;
    }

    /** The gender choice of someone who needs a roommate. Null for a private room, or when no room is needed. */
    private static function sharedRoomGender(Person $person): ?string
    {
        return in_array('room', $person->needs, true) && $person->roomType !== null && $person->roomType !== 'own_room'
            ? $person->roomGender : null;
    }

    /** Every bed choice fits every other, so only gender is left. A gender not given never fits `same_only`. */
    private static function canShareRoom(Person $a, Person $b): bool
    {
        [$mine, $theirs] = [self::sharedRoomGender($a), self::sharedRoomGender($b)];
        if ($mine === null || $theirs === null) {
            return false;
        }

        return ($mine === 'any' && $theirs === 'any') || ($a->gender !== null && $a->gender === $b->gender);
    }

    // ---------- Share of the points for one member: 0 to 1, or null when either side did not answer ----------

    /** @param  array<string, array{name: string, genres: list<string>}>  $artists */
    private function share(string $factor, Person $a, Person $b, array $artists): float
    {
        return (float) (match ($factor) {
            'travel' => $this->travelShare($a, $b),
            'budget' => $this->budgetShare($a, $b),
            'music' => $this->musicShare($a, $b, $artists),
            'style' => $this->styleShare($a->style, $b->style),
            'language' => self::languageShare($a, $b),
        } ?? $this->rules['partial']);
    }

    /** @return 'city'|'country'|'none'|'unknown' */
    private static function travelLink(Person $a, Person $b): string
    {
        [$cityA, $cityB] = [self::cityKey($a->originCity), self::cityKey($b->originCity)];
        $bothCountries = $a->originCountry !== null && $b->originCountry !== null;
        $sameCountry = $bothCountries && mb_strtoupper($a->originCountry) === mb_strtoupper($b->originCountry);

        return match (true) {
            // Paris in France is not Paris in Texas.
            $bothCountries && ! $sameCountry => 'none',
            $cityA !== '' && $cityA === $cityB => 'city',
            $sameCountry => 'country',
            default => 'unknown',
        };
    }

    private function travelShare(Person $a, Person $b): ?float
    {
        return match (self::travelLink($a, $b)) {
            'unknown' => null, 'city' => 1.0, 'country' => (float) $this->rules['partial'], 'none' => 0.0,
        };
    }

    /**
     * Down to the nearest step, so that nobody can find someone's budget by trying amounts. Always in the currency the
     * person chose, before any conversion: otherwise trying other currencies would tell more.
     */
    private function budgetStep(int $minor): int
    {
        if ($minor < 10) {
            return $minor;
        }
        $scale = 1;
        while ($minor >= 100 * $scale) {
            $scale *= 10;
        }

        return max(array_filter(array_map(fn (int $step): int => $step * $scale, $this->rules['budget_steps']), fn (int $step): bool => $step <= $minor));
    }

    /** The gap divided by the larger budget: the same from both sides and never above 1. */
    private function budgetShare(Person $a, Person $b): ?float
    {
        if ($a->budgetMinor === null || $a->budgetCurrency === null || $b->budgetMinor === null || $b->budgetCurrency === null) {
            return null;
        }
        // Two currencies meet in US dollars, so that rounding does not depend on who is looking.
        $common = $a->budgetCurrency === $b->budgetCurrency ? $a->budgetCurrency : 'USD';
        $mine = Estimate::convert($this->budgetStep($a->budgetMinor), $a->budgetCurrency, $common);
        $theirs = Estimate::convert($this->budgetStep($b->budgetMinor), $b->budgetCurrency, $common);
        if ($mine === null || $theirs === null) {
            return null;
        }
        $larger = max($mine, $theirs);
        $difference = $larger === 0.0 ? 0.0 : abs($mine - $theirs) / $larger;
        ['budget_full_within' => $full, 'budget_zero_at' => $zero] = $this->rules;

        return min(1.0, max(0.0, ($zero - $difference) / ($zero - $full)));
    }

    /**
     * One yes or no for the whole group: do at least two of three or more members have the viewer's section? If not, it
     * counts as not answered. Otherwise trying one section after the other would tell where a certain person will be.
     *
     * @param  list<Person>  $members
     */
    private function sectionShare(Person $viewer, array $members): float
    {
        $mine = self::sectionKey($viewer->ticketSection);
        $alike = $mine === '' ? 0 : count(array_filter($members, fn (Person $m): bool => self::sectionKey($m->ticketSection) === $mine));

        return count($members) >= $this->rules['section_group_from'] && $alike >= $this->rules['section_shared_by'] ? 1.0 : (float) $this->rules['partial'];
    }

    /** @param  array<string, array{name: string, genres: list<string>}>  $artists */
    private function musicShare(Person $a, Person $b, array $artists): ?float
    {
        if ($a->favoriteArtistIds === [] || $b->favoriteArtistIds === []) {
            return null;
        }
        $inCommon = self::sharedArtists($a, $b);
        // A shared artist already brings their genres along; those are not counted a second time.
        $extraGenres = array_diff(self::sharedGenres($a, $b, $artists), self::genresOf($inCommon, $artists));

        return min(1.0, (count($inCommon) + count($extraGenres)) / $this->rules['music_full_at']);
    }

    private function styleShare(?string $a, ?string $b): ?float
    {
        if ($a === null || $b === null) {
            return null;
        }
        $steps = abs(array_search($a, self::STYLES, true) - array_search($b, self::STYLES, true));

        return match ($steps) {
            0 => 1.0, 1 => (float) $this->rules['partial'], default => 0.0,
        };
    }

    private static function languageShare(Person $a, Person $b): ?float
    {
        if ($a->languages === [] || $b->languages === []) {
            return null;
        }

        return self::shared($a->languages, $b->languages) === [] ? 0.0 : 1.0;
    }

    // ---------- Reasons ----------

    /**
     * Only things the viewer already said about themselves. Never an amount, an age, a gender or a nationality.
     *
     * @param  list<Person>  $members
     * @param  array<string, array{name: string, genres: list<string>}>  $artists
     * @return ?array<string, mixed>
     */
    private function reasonFor(string $factor, Person $viewer, array $members, array $artists): ?array
    {
        return match ($factor) {
            'travel' => self::travelReason($viewer, $members),
            'budget' => ['kind' => 'similar_budget'],
            'section' => (string) $viewer->ticketSection === '' ? null : ['kind' => 'same_section', 'section' => $viewer->ticketSection],
            'music' => $this->musicReason($viewer, $members, $artists),
            'style' => $viewer->style === null ? null : ['kind' => 'same_style', 'style' => $viewer->style],
            'language' => self::languageReason($viewer, $members),
        };
    }

    /**
     * @param  list<Person>  $members
     * @return array<string, string>
     */
    private static function travelReason(Person $viewer, array $members): array
    {
        $links = array_map(fn (Person $m): string => self::travelLink($viewer, $m), $members);
        // With people from several cities, the country they all travel from is the more accurate sentence.
        $onlyCountryFitsAll = in_array('country', $links, true) && array_diff($links, ['city', 'country']) === [];

        return $onlyCountryFitsAll && (string) $viewer->originCountry !== ''
            ? ['kind' => 'same_country', 'country' => $viewer->originCountry]
            : ['kind' => 'same_city', 'city' => $viewer->originCity];
    }

    /**
     * @param  list<Person>  $members
     * @param  array<string, array{name: string, genres: list<string>}>  $artists
     * @return ?array<string, mixed>
     */
    private function musicReason(Person $viewer, array $members, array $artists): ?array
    {
        $most = $this->rules['music_full_at'];
        $perMember = array_map(fn (Person $m): array => self::sharedArtists($viewer, $m), $members);
        $known = array_filter(self::mostShared($perMember, self::unique($viewer->favoriteArtistIds)), fn (string $id): bool => isset($artists[$id]));
        $names = array_slice(array_map(fn (string $id): string => $artists[$id]['name'], array_values($known)), 0, $most);
        $genres = array_slice(self::mostShared(
            array_map(fn (Person $m): array => self::sharedGenres($viewer, $m, $artists), $members),
            self::genresOf($viewer->favoriteArtistIds, $artists),
        ), 0, $most);
        // Artists say more than genres, but only when they connect the viewer to at least half of the group.
        $artistsConnect = count(array_filter($perMember)) * 2 >= count($members);
        if ($names !== [] && ($artistsConnect || $genres === [])) {
            return ['kind' => 'shared_artists', 'names' => $names];
        }

        return $genres === [] ? null : ['kind' => 'shared_genres', 'genres' => $genres];
    }

    /**
     * @param  list<Person>  $members
     * @return ?array<string, string>
     */
    private static function languageReason(Person $viewer, array $members): ?array
    {
        $language = self::mostShared(
            array_map(fn (Person $m): array => self::shared($viewer->languages, $m->languages), $members), self::unique($viewer->languages),
        )[0] ?? '';

        return $language === '' ? null : ['kind' => 'shared_language', 'language' => $language];
    }

    /**
     * What the viewer has in common with members, most widely shared first, then in the viewer's own order.
     *
     * @param  list<list<string>>  $perMember
     * @param  list<string>  $order
     * @return list<string>
     */
    private static function mostShared(array $perMember, array $order): array
    {
        $count = fn (string $item): int => count(array_filter($perMember, fn (array $items): bool => in_array($item, $items, true)));
        $found = array_values(array_filter($order, fn (string $item): bool => $count($item) > 0));
        usort($found, fn (string $a, string $b): int => $count($b) <=> $count($a));

        return $found;
    }

    // ---------- Ranking ----------

    /**
     * @param  array<string, array{name: string, genres: list<string>}>  $artists
     * @return array{exact: float, spots: int, created: int, result: Ranked}
     */
    private function evaluate(Person $viewer, Candidate $candidate, array $artists): array
    {
        $members = $candidate->members;
        $factors = [];
        $sum = 0.0;
        foreach (self::FACTORS as $factor) {
            $share = $factor === 'section' ? $this->sectionShare($viewer, $members) : $this->averageShare($factor, $viewer, $members, $artists);
            $points = $share * $this->rules['weights'][$factor];
            $factors[] = ['factor' => $factor, 'share' => $share, 'points' => $points];
            $sum += $points;
        }
        $exact = self::steady($sum);

        $strong = array_filter($factors, fn (array $f): bool => $f['share'] >= $this->rules['reason_minimum_share']);
        // Sorting is stable, so equal points keep the order of FACTORS.
        usort($strong, fn (array $a, array $b): int => $b['points'] <=> $a['points']);
        $reasons = array_filter(array_map(fn (array $f): ?array => $this->reasonFor($f['factor'], $viewer, $members, $artists), $strong));

        return [
            'exact' => $exact,
            'spots' => $this->openSpots($candidate),
            'created' => $candidate->createdAt,
            'result' => new Ranked(
                $candidate->groupId, (int) Js::round($exact), $exact >= $this->rules['close_match_minimum'],
                array_slice(array_values($reasons), 0, $this->rules['maximum_reasons']),
            ),
        ];
    }

    /**
     * @param  list<Person>  $members
     * @param  array<string, array{name: string, genres: list<string>}>  $artists
     */
    private function averageShare(string $factor, Person $viewer, array $members, array $artists): float
    {
        $total = 0.0;
        foreach ($members as $member) {
            $total += $this->share($factor, $viewer, $member, $artists);
        }

        return self::steady($total / count($members));
    }

    // ---------- Small tools ----------

    /** Cuts floating-point noise, so that equal groups really tie whatever order their members came in. */
    private static function steady(float $value): float
    {
        return Js::round($value * 1e9) / 1e9;
    }

    /** Not App\Support\Plain: here an accent makes another city, as in the app. */
    private static function plain(string $text): string
    {
        $compact = fn (string $t): string => Normalizer::normalize($t, Normalizer::FORM_KC) ?: $t;

        return $compact(mb_strtolower($compact($text), 'UTF-8'));
    }

    public static function cityKey(string $city): string
    {
        return Js::squish(self::plain($city));
    }

    private static function sectionKey(?string $section): string
    {
        return Js::withoutSpaces(self::plain($section ?? ''));
    }

    /**
     * @param  list<string>  $items
     * @return list<string>
     */
    private static function unique(array $items): array
    {
        return array_values(array_unique($items, SORT_STRING));
    }

    /**
     * @param  list<string>  $mine
     * @param  list<string>  $theirs
     * @return list<string>
     */
    private static function shared(array $mine, array $theirs): array
    {
        return array_values(array_filter(self::unique($mine), fn (string $x): bool => in_array($x, $theirs, true)));
    }

    /** @return list<string> */
    private static function sharedArtists(Person $a, Person $b): array
    {
        return self::shared($a->favoriteArtistIds, $b->favoriteArtistIds);
    }

    /**
     * @param  array<string, array{name: string, genres: list<string>}>  $artists
     * @return list<string>
     */
    private static function sharedGenres(Person $a, Person $b, array $artists): array
    {
        return self::shared(self::genresOf($a->favoriteArtistIds, $artists), self::genresOf($b->favoriteArtistIds, $artists));
    }

    /**
     * @param  list<string>  $ids
     * @param  array<string, array{name: string, genres: list<string>}>  $artists
     * @return list<string>
     */
    private static function genresOf(array $ids, array $artists): array
    {
        return self::unique(array_merge(...array_map(fn (string $id): array => $artists[$id]['genres'] ?? [], $ids)));
    }
}
