<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Domain\Concerts\Standing;
use App\Domain\Push\Notifier;
use App\Models\Admin;
use App\Models\Concert;
use App\Models\Membership;
use App\Models\Plan;
use App\Models\Report;
use App\Support\Changes;
use App\Support\ConcertLock;
use App\Support\Iso;
use App\Support\Plain;
use App\Support\ServiceError;
use DateTimeInterface;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;

/** What moderators can do about concerts. Throws `not_allowed` when it no longer applies. */
final class ConcertReview
{
    public const array ACTIONS = ['confirm', 'clear', 'remove', 'postpone', 'cancel'];

    /** What {@see list()} can show. */
    public const array FILTERS = ['waiting', 'upcoming', 'past', 'cancelled', 'all'];

    /** Decisions about what the concert says. They only count for exactly what the moderator saw. */
    public const array ABOUT_CONTENT = ['confirm', 'clear', 'remove'];

    /** @return LengthAwarePaginator<int, Concert> not checked yet, or confirmed and under review again: reported ones first, then the soonest, past ones last */
    public static function waiting(): LengthAwarePaginator
    {
        return self::waitingQuery()->paginate(20);
    }

    /**
     * For the website, where every concert can be found.
     *
     * @param  value-of<self::FILTERS>  $filter
     * @return LengthAwarePaginator<int, Concert> what comes next first, and what is over with the latest first
     */
    public static function list(string $filter, string $text): LengthAwarePaginator
    {
        $query = match ($filter) {
            'waiting' => self::waitingQuery(),
            'upcoming' => self::withReports()->whereNull('removed_at')->where('status', '<>', 'cancelled')->where('ends_at', '>', now())->orderBy('starts_at'),
            'past' => self::withReports()->whereNull('removed_at')->where('status', '<>', 'cancelled')->where('ends_at', '<=', now())->orderByDesc('starts_at'),
            'cancelled' => self::withReports()->where(fn ($q) => $q->where('status', 'cancelled')->orWhereNotNull('removed_at'))->orderByDesc('starts_at'),
            'all' => self::withReports()->orderByDesc('starts_at'),
        };

        return $query->when($text !== '', fn (Builder $q) => self::matching($q, $text))->orderBy('id')->paginate(20);
    }

    /** @return Collection<int, Concert> upcoming concerts of any kind */
    public static function search(string $text): Collection
    {
        return self::matching(self::withReports(), $text)->whereNull('removed_at')->where('ends_at', '>', now())
            ->orderBy('starts_at')->orderBy('id')->limit(30)->get();
    }

    /** @return array<string> what still makes sense for this concert */
    public static function actionsFor(Concert $concert): array
    {
        if ($concert->removed_at !== null) {
            return [];
        }
        $upcoming = $concert->ends_at->gt(now()) && in_array($concert->status, ['scheduled', 'postponed'], true);

        return array_values(array_filter(self::ACTIONS, fn (string $action): bool => match ($action) {
            'confirm' => ! $concert->checked || Standing::underReview($concert),
            'remove' => ! $concert->checked || $concert->from_fan,
            'clear' => ! $concert->checked && self::target($concert)->reports()->where('status', '<>', 'closed')->exists(),
            'postpone' => $upcoming && $concert->status === 'scheduled',
            'cancel' => $upcoming,
        }));
    }

    /** Changes with everything the concert page shows and a fan can edit. */
    public static function fingerprint(Concert $concert): string
    {
        $venue = $concert->venue;

        return hash('sha256', json_encode([
            $concert->title, $concert->artists->pluck('name')->all(), $venue->name, $venue->city, $venue->country, $venue->time_zone,
            $venue->latitude, $venue->longitude, Iso::instant($concert->starts_at), Iso::instant($concert->ends_at), $concert->official_url,
        ], JSON_THROW_ON_ERROR));
    }

    public static function isAsShown(Concert $concert, string $action, string $shown): bool
    {
        return ! in_array($action, self::ABOUT_CONTENT, true) || hash_equals(self::fingerprint($concert), $shown);
    }

    /** @param string $shown the {@see fingerprint()} of what the moderator looked at. Throws `concert_changed` when it differs now. */
    public static function decide(Admin $admin, string $concertId, string $action, string $note, DateTimeInterface $seenUntil, string $shown): void
    {
        ConcertLock::run($concertId, function () use ($admin, $concertId, $action, $note, $seenUntil, $shown): void {
            $concert = Concert::query()->with(['venue', 'artists'])->findOrFail($concertId);
            ModerationLog::refuseUnless(in_array($action, self::actionsFor($concert), true));
            // Here and not earlier: the fan's changes wait for the same lock.
            self::isAsShown($concert, $action, $shown) || throw new ServiceError('concert_changed');
            self::apply($concert, $action);
            if (in_array($action, self::ABOUT_CONTENT, true)) {
                ModerationLog::closeReports(self::target($concert), $seenUntil);
            }
            ModerationLog::add($admin, "concert_{$action}", 'concert', $concert->id, $note);
            Changes::notify(self::peopleOf($concert->id), ['concerts', 'groups', 'chat']);
            if (in_array($action, ['remove', 'postpone', 'cancel'], true)) {
                Notifier::concertChanged($concert);
            }
        });
    }

    /** @return array<string> everyone whose screens show this concert as theirs */
    public static function peopleOf(string $concertId): array
    {
        return [
            ...Plan::query()->where('concert_id', $concertId)->where('status', 'active')->pluck('user_id'),
            ...Membership::query()->where('concert_id', $concertId)->whereIn('status', ['member', 'requested', 'waitlisted'])->pluck('user_id'),
            ...Concert::query()->whereKey($concertId)->whereNotNull('added_by')->pluck('added_by'),
        ];
    }

    private static function apply(Concert $concert, string $action): void
    {
        match ($action) {
            'confirm' => $concert->update(['checked' => true]),
            'remove' => $concert->update(['removed_at' => now()]),
            'postpone' => $concert->update(['status' => 'postponed']),
            'cancel' => $concert->update(['status' => 'cancelled']),
            'clear' => null,
        };
    }

    private static function target(Concert $concert): ReportTarget
    {
        return new ReportTarget('concert', $concert->id);
    }

    /** @return Builder<Concert> */
    private static function waitingQuery(): Builder
    {
        return self::withReports()->whereNull('removed_at')
            ->where(fn ($q) => $q->where('checked', false)->orWhereIn('concerts.id', Standing::reviewed()))
            ->orderByDesc('open_reports')->orderByRaw('ends_at <= now()')->orderBy('starts_at')->orderBy('id');
    }

    /**
     * @param  Builder<Concert>  $query
     * @return Builder<Concert>
     */
    private static function matching(Builder $query, string $text): Builder
    {
        $plain = '%'.addcslashes(Plain::text($text), '%_\\').'%';
        $typed = '%'.addcslashes($text, '%_\\').'%';

        return $query->where(fn ($q) => $q->where('title', 'ilike', $typed)
            ->orWhereHas('artists', fn ($a) => $a->where('name_plain', 'like', $plain))
            ->orWhereHas('venue', fn ($v) => $v->where('name', 'ilike', $typed)->orWhere('city', 'ilike', $typed)));
    }

    /** @return Builder<Concert> */
    private static function withReports(): Builder
    {
        return Concert::query()->with(['venue', 'artists'])->select('concerts.*')->selectSub(
            Report::query()->selectRaw('count(*)')->where('target_type', 'concert')->where('status', '<>', 'closed')
                ->whereRaw('reports.target_id = concerts.id::text'),
            'open_reports',
        );
    }
}
