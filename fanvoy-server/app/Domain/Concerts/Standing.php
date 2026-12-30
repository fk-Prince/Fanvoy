<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

use App\Models\Concert;
use App\Models\Membership;
use App\Models\Plan;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/** Whether a concert can be joined, and whether the fan who added it may still change it. */
final class Standing
{
    /** @return ?string null when people can join, or `cancelled`, `past`, `checking` */
    public static function closedReason(Concert $concert): ?string
    {
        return self::many(new Collection([$concert]), null)[$concert->id]['closedReason'];
    }

    /** Reported by enough different people. The fan who added it does not count. */
    public static function underReview(Concert $concert): bool
    {
        return self::canBeReviewed($concert) && self::reviewed()->where('c.id', $concert->id)->exists();
    }

    /** A confirmed one too, because moderators can be fooled. Fanvoy's own concerts cannot be closed by reports. */
    private static function canBeReviewed(Concert $concert): bool
    {
        return ! $concert->checked || $concert->from_fan;
    }

    /** @return 'editable'|'locked'|null null for everyone but the fan who added it */
    public static function forAdder(Concert $concert, ?string $viewerId): ?string
    {
        return self::many(new Collection([$concert]), $viewerId)[$concert->id]['forAdder'];
    }

    /**
     * All answers for a whole list, with at most three queries however long it is. `hidesDetails`: it was removed as
     * fake, or is under review and this is not the fan who added it. Its link and venue must not lead anyone anywhere.
     *
     * @param  Collection<int, Concert>  $concerts
     * @return array<string, array{closedReason: ?string, forAdder: 'editable'|'locked'|null, hidesDetails: bool}> by concert id
     */
    public static function many(Collection $concerts, ?string $viewerId): array
    {
        $reviewable = $concerts->filter(self::canBeReviewed(...))->modelKeys();
        $reviewed = $reviewable === [] ? [] : self::reviewed()->whereIn('c.id', $reviewable)->pluck('c.id')->flip()->all();

        $mine = $viewerId === null ? [] : $concerts->where('checked', false)->where('added_by', $viewerId)->modelKeys();
        $shared = $mine === [] ? [] : Plan::query()->whereIn('concert_id', $mine)->where('status', 'active')
            ->where('user_id', '<>', $viewerId)->distinct()->pluck('concert_id')
            ->merge(Membership::query()->whereIn('concert_id', $mine)->where('user_id', '<>', $viewerId)
                ->whereIn('status', ['member', 'requested', 'waitlisted'])->distinct()->pluck('concert_id'))
            ->flip()->all();

        $answers = [];
        foreach ($concerts as $concert) {
            $closed = match (true) {
                $concert->status === 'cancelled', $concert->removed_at !== null => 'cancelled',
                $concert->status === 'finished', $concert->ends_at->lte(now()) => 'past',
                isset($reviewed[$concert->id]) => 'checking',
                default => null,
            };
            $answers[$concert->id] = ['closedReason' => $closed, 'forAdder' => match (true) {
                $viewerId === null, $concert->added_by !== $viewerId => null,
                $concert->checked, $closed !== null, isset($shared[$concert->id]) => 'locked',
                default => 'editable',
            }, 'hidesDetails' => $concert->removed_at !== null
                || (isset($reviewed[$concert->id]) && ($viewerId === null || $concert->added_by !== $viewerId))];
        }

        return $answers;
    }

    /** The ids of all concerts under review, as a query. Its concerts table is called `c`. */
    public static function reviewed(): Builder
    {
        return DB::table('reports as r')->join('concerts as c', fn ($join) => $join->whereRaw('r.target_id = c.id::text'))
            ->where('r.target_type', 'concert')->where('r.status', '<>', 'closed')
            ->where(fn (Builder $q) => $q->where('c.checked', false)->orWhere('c.from_fan', true))
            ->whereNotNull('r.reporter_id')->whereRaw('r.reporter_id is distinct from c.added_by')
            // A moderator already answered this person about the concert as it is now. Otherwise the same few accounts could
            // close it again after every answer. Once it changed, what they report from then on counts. A closed report keeps the time of the answer in `updated_at`.
            ->whereNotExists(fn (Builder $q) => $q->from('reports as answered')
                ->whereColumn('answered.target_id', 'r.target_id')->where('answered.target_type', 'concert')
                ->whereColumn('answered.reporter_id', 'r.reporter_id')->where('answered.status', 'closed')
                ->whereRaw('(c.details_changed_at is null or answered.updated_at >= c.details_changed_at or r.created_at <= c.details_changed_at)'))
            ->groupBy('c.id')->havingRaw('count(distinct r.reporter_id) >= ?', [config('fanvoy.fan_concerts.reports_until_review')])
            ->select('c.id');
    }
}
