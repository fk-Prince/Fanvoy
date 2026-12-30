<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

use App\Models\Concert;
use App\Support\Iso;
use App\Support\Plain;
use App\Views\ConcertView;
use Collator;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\LazyCollection;
use stdClass;

/**
 * Finding concerts. A port of `concerts.ts` in the app. SQL narrows the rows down and puts them in order; the exact
 * rules for words and for dates at the venue run here, because the database folds letters differently.
 */
final class Search
{
    /** The soonest ones. Whoever wants more can narrow the search. */
    public const int MAXIMUM = 300;

    private const int PAGE = 1000;

    /** The cities with the most concerts come first when there are more. */
    public const int MAXIMUM_CITIES = 1000;

    /**
     * @param  array{query: string, placeType: ?string, placeValue: ?string, from: ?string, to: ?string, kind: ?string}  $filter
     * @return Collection<int, Concert> soonest first
     */
    public static function find(array $filter): Collection
    {
        ['placeType' => $placeType, 'placeValue' => $place, 'from' => $from, 'to' => $to, 'kind' => $kind] = $filter;
        $words = preg_split('/\s+/u', Plain::text($filter['query']), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $city = $placeType === 'city' ? Plain::text((string) $place) : null;
        $country = $placeType === 'country' ? strtoupper((string) $place) : null;
        if ($country !== null && preg_match('/^[A-Z]{2}$/D', $country) !== 1) {
            return new Collection;
        }

        $concerts = self::upcoming()
            ->when($country, fn (Builder $q) => $q->where('venues.country', $country))
            ->when($kind, fn (Builder $q) => $q->where('concerts.kind', $kind))
            // Two days wider than asked for, since no clock on earth is further from UTC than that.
            ->when(self::isNear($from), fn (Builder $q) => $q->where('concerts.ends_at', '>=', Iso::instant(Carbon::parse($from, 'UTC')->subDays(2))))
            ->when(self::isNear($to), fn (Builder $q) => $q->where('concerts.starts_at', '<=', Iso::instant(Carbon::parse($to, 'UTC')->addDays(2))))
            ->select(['concerts.id', 'title', 'kind', 'starts_at', 'ends_at', 'venues.name as venue', 'city', 'time_zone'])
            ->selectRaw('(select json_agg(a.name order by ac.position) from artist_concert ac join artists a on a.id = ac.artist_id where ac.concert_id = concerts.id) as artists');
        $ids = self::inOrder($concerts)->filter(fn (stdClass $row): bool => ($city === null || Plain::text($row->city) === $city)
            && self::matchesDates($row, $from, $to)
            && self::matchesWords($row, $words))->take(self::MAXIMUM)->pluck('id')->all();

        return Concert::query()->whereKey($ids)->orderBy('starts_at')->orderBy('id')->get();
    }

    /** @return array{cities: list<string>, countries: list<string>} */
    public static function places(): array
    {
        $cities = self::upcoming()->groupBy('city')->orderByRaw('count(*) desc')->orderBy('city')->limit(self::MAXIMUM_CITIES)->pluck('city')->all();
        $countries = self::upcoming()->distinct()->pluck('country')->all();
        $order = new Collator('en');
        $order->sort($cities);
        $order->sort($countries);

        return ['cities' => array_values($cities), 'countries' => array_values($countries)];
    }

    /**
     * Soonest first, a page at a time and only as far as someone reads. Each page starts behind the last row of the one
     * before: with a row number instead, the database would go through all earlier pages again for every new one.
     *
     * @return LazyCollection<int, stdClass>
     */
    private static function inOrder(Builder $concerts): LazyCollection
    {
        return LazyCollection::make(function () use ($concerts) {
            $last = null;
            do {
                $page = (clone $concerts)->when($last, fn (Builder $q) => $q->whereRaw('(concerts.starts_at, concerts.id) > (?, ?)', [$last->starts_at, $last->id]))
                    ->orderBy('concerts.starts_at')->orderBy('concerts.id')->limit(self::PAGE)->get();
                yield from $page->all();
                $last = $page->last();
            } while ($page->count() === self::PAGE);
        });
    }

    /** Cancelled and postponed shows stay in, so that people find out. Reported ones wait outside until they are checked. */
    private static function upcoming(): Builder
    {
        return DB::table('concerts')->join('venues', 'venues.id', '=', 'concerts.venue_id')
            ->where('concerts.status', '<>', 'finished')->where('concerts.ends_at', '>', Iso::instant(now()))
            ->whereNull('concerts.removed_at')
            ->where(fn (Builder $q) => $q->where('concerts.status', 'cancelled')->orWhereNotIn('concerts.id', Standing::reviewed()));
    }

    /** @param  array<string>  $words */
    private static function matchesWords(stdClass $row, array $words): bool
    {
        if ($words === []) {
            return true;
        }
        /** @var list<string> $artists */
        $artists = json_decode($row->artists ?? '[]', true);
        $text = Plain::text(implode("\n", [$row->title ?? ConcertView::joinNames($artists), ...$artists, $row->venue, $row->city]));

        foreach ($words as $word) {
            if (! str_contains($text, $word)) {
                return false;
            }
        }

        return true;
    }

    /** Compares calendar dates at the venue, which is what a poster or ticket shows. */
    private static function matchesDates(stdClass $row, ?string $from, ?string $to): bool
    {
        if ($from === null && $to === null) {
            return true;
        }
        $first = LocalTime::date(Carbon::parse($row->starts_at), $row->time_zone);
        // A single show belongs to the day it starts, even if it ends after midnight. A festival ending exactly at
        // midnight does not reach the next day.
        $last = $row->kind === 'festival' ? LocalTime::date(Carbon::parse($row->ends_at)->subMillisecond(), $row->time_zone) : $first;

        return ($from === null || $last >= $from) && ($to === null || $first <= $to);
    }

    /** Dates far from today would leave the range the database can hold; the exact check still sees them. */
    private static function isNear(?string $date): bool
    {
        return $date !== null && $date > '1990' && $date < '2200';
    }
}
