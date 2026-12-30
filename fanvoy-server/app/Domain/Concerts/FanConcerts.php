<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

use App\Models\Artist;
use App\Models\Concert;
use App\Models\Venue;
use App\Support\Changes;
use App\Support\ConcertLock;
use App\Support\DailyLimit;
use App\Support\Iso;
use App\Support\Plain;
use App\Support\ServiceError;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Concerts that fans add. A port of `fanConcerts.ts` in the app. */
final class FanConcerts
{
    private const int EARTH_KM = 6371;

    /**
     * @param  array<mixed>  $body
     * @return array{Concert, bool} the concert, and whether it is new
     */
    public static function add(string $viewerId, array $body): array
    {
        $input = ConcertInput::from($body);

        return DB::transaction(function () use ($viewerId, $input): array {
            CatalogLock::take();
            DailyLimit::takeTurns($viewerId);
            $known = self::findSame($input);
            if ($known !== null) {
                // Found to be fake. Say that it exists, but do not lead anyone to it.
                return $known->removed_at === null ? [$known, false] : throw new ServiceError('concert_exists');
            }

            $recent = Concert::query()->where('added_by', $viewerId)->where('created_at', '>', Iso::instant(now()->subDay()))->count()
                // Of an account that this person deleted since then, see KeptLimits.
                + DB::table('daily_actions')->where('user_id', $viewerId)->where('kind', 'concert')->where('created_at', '>', Iso::instant(now()->subDay()))->count();
            if ($recent >= config('fanvoy.fan_concerts.maximum_per_day')) {
                throw new ServiceError('too_many_concerts');
            }

            $concert = Concert::query()->create([
                'venue_id' => Venue::query()->create($input->venueFields())->id,
                'starts_at' => $input->startsAt, 'ends_at' => $input->endsAt, 'official_url' => $input->officialUrl,
                'added_by' => $viewerId, 'checked' => false,
            ]);
            $concert->artists()->attach(self::artistNamed($input->artist)->id, ['position' => 0]);
            Changes::notify([$viewerId], ['concerts']);

            return [$concert->refresh(), true];
        }, 3);
    }

    /** @param  array<mixed>  $body */
    public static function update(string $viewerId, string $concertId, array $body): Concert
    {
        if (! Str::isUuid($concertId)) {
            throw new ServiceError('not_found');
        }

        return ConcertLock::run($concertId, function () use ($viewerId, $concertId, $body): Concert {
            $concert = Concert::query()->with(['artists', 'venue'])->find($concertId) ?? throw new ServiceError('not_found');
            match (Standing::forAdder($concert, $viewerId)) {
                null => throw new ServiceError('not_allowed'),
                'locked' => throw new ServiceError('concert_locked'),
                'editable' => null,
            };
            $input = ConcertInput::from($body);
            CatalogLock::take();
            DailyLimit::takeTurns($viewerId);
            if (self::findSame($input, $concert->id) !== null) {
                throw new ServiceError('concert_exists');
            }

            $before = $concert->artists->modelKeys();
            $concert->artists()->sync([self::artistNamed($input->artist)->id => ['position' => 0]]);
            $concert->fill(['starts_at' => $input->startsAt, 'ends_at' => $input->endsAt, 'official_url' => $input->officialUrl]);
            $concert->venue->fill($input->venueFields());
            if ($concert->isDirty() || $concert->venue->isDirty() || $concert->artists()->pluck('artists.id')->all() !== $before) {
                $concert->details_changed_at = now();
            }
            $concert->venue->save();
            $concert->touch();
            Unused::drop($before);
            Changes::notify([$viewerId], ['concerts']);

            return $concert->refresh();
        });
    }

    /** Includes concerts under review and removed ones, so that a reported one cannot simply be added again. */
    private static function findSame(ConcertInput $input, ?string $exceptId = null): ?Concert
    {
        // First everything that could match, by a wide margin. The exact rules need the clock at each venue.
        $near = Concert::query()->with(['artists', 'venue'])
            ->where('starts_at', '>=', Iso::instant($input->startsAt->copy()->subDays(3)))
            ->where('starts_at', '<=', Iso::instant($input->startsAt->copy()->addDays(3)))
            ->when($exceptId, fn ($q, $id) => $q->whereKeyNot($id))
            ->where(fn ($q) => $q->whereNotNull('title')
                ->orWhereHas('artists', fn ($a) => $a->where('name_plain', Artist::key($input->artist)))
                ->orHas('artists', '>', 1)
                ->orWhereNotNull('removed_at')->orWhereIn('id', Standing::reviewed()))
            // One that people can open is a better answer than a removed one.
            ->orderByRaw('removed_at is not null')->orderBy('created_at')->orderBy('id')->get();
        $standings = Standing::many($near, null);

        // A removed or reported one also stops names that only look the same. An honest show is not held to that.
        return $near->first(fn (Concert $c): bool => self::isSame($c, $input, Plain::same(...)))
            ?? $near->first(fn (Concert $c): bool => $standings[$c->id]['hidesDetails'] && self::isSame($c, $input, LookAlike::same(...)));
    }

    /** @param  Closure(string, string): bool  $equal */
    private static function isSame(Concert $concert, ConcertInput $input, Closure $equal): bool
    {
        $names = $concert->artists->map(fn (Artist $a): string => $a->name);

        return LocalTime::date($concert->starts_at, $concert->venue->time_zone) === $input->date
            && $names->push($concert->title ?? $names->join(' and '))->contains(fn (string $name): bool => $equal($name, $input->artist))
            && ($equal($concert->venue->city, $input->city)
                || self::kmBetween($concert->venue, $input) <= config('fanvoy.fan_concerts.same_show_within_km'));
    }

    /** Distance over the ground in kilometers. */
    private static function kmBetween(Venue $a, ConcertInput $b): float
    {
        $h = sin(deg2rad($b->latitude - $a->latitude) / 2) ** 2
            + cos(deg2rad($a->latitude)) * cos(deg2rad($b->latitude)) * sin(deg2rad($b->longitude - $a->longitude) / 2) ** 2;

        return 2 * self::EARTH_KM * asin(min(1, sqrt($h)));
    }

    private static function artistNamed(string $name): Artist
    {
        return Artist::query()->firstWhere('name_plain', Artist::key($name)) ?? Artist::query()->create(['name' => $name]);
    }
}
