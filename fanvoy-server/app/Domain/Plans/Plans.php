<?php

declare(strict_types=1);

namespace App\Domain\Plans;

use App\Domain\Concerts\Standing;
use App\Domain\Groups\GroupAccess;
use App\Domain\Groups\GroupNews;
use App\Domain\Groups\GroupRules;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Plan;
use App\Support\Changes;
use App\Support\ConcertLock;
use App\Support\DailyLimit;
use App\Support\ServiceError;
use App\Views\ConcertView;
use App\Views\GroupView;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Str;

/** Who goes to which concert, and how. A port of `services/sample/plans.ts`. */
final class Plans
{
    public static function active(string $userId, string $concertId): ?Plan
    {
        return Str::isUuid($concertId)
            ? Plan::query()->where('user_id', $userId)->where('concert_id', $concertId)->where('status', 'active')->first()
            : null;
    }

    public static function requireJoinable(string $concertId): void
    {
        $concert = Str::isUuid($concertId) ? Concert::query()->find($concertId) : null;
        if ($concert === null) {
            throw new ServiceError('not_found');
        }
        if (Standing::closedReason($concert) !== null) {
            throw new ServiceError('concert_closed');
        }
    }

    /** @param  array<mixed>  $input */
    public static function save(string $userId, string $concertId, array $input): Plan
    {
        $columns = PlanInput::columns($input);
        if (! Str::isUuid($concertId)) {
            throw new ServiceError('not_found');
        }

        return ConcertLock::run($concertId, function () use ($userId, $concertId, $columns): Plan {
            self::requireJoinable($concertId);
            DailyLimit::takeTurns($userId);
            // One plan per person and concert: a withdrawn one is taken up again instead of adding a second.
            $plan = Plan::query()->firstOrNew(['user_id' => $userId, 'concert_id' => Str::lower($concertId)]);
            if (! $plan->exists || $plan->status !== 'active') {
                self::requireRoomForOneMore($userId);
            }
            $plan->fill([...$columns, 'status' => 'active']);
            AnswerLimits::beforeSaving($plan);
            $plan->touch();
            Changes::notify([$userId], ['groups', 'concerts']);

            return $plan;
        });
    }

    /** Nobody goes to more. Without an end, one account could put itself into every concert. */
    private static function requireRoomForOneMore(string $userId): void
    {
        $coming = Plan::query()->where('user_id', $userId)->where('status', 'active')
            ->whereHas('concert', fn ($q) => $q->whereNotIn('status', ['cancelled', 'finished'])->whereNull('removed_at')->where('ends_at', '>', now()))->count();
        if ($coming >= config('fanvoy.plans.maximum_coming')) {
            throw new ServiceError('too_many_plans');
        }
    }

    /** Also leaves the group and cancels open requests for this concert. */
    public static function withdraw(string $userId, string $concertId): void
    {
        if (! Str::isUuid($concertId)) {
            throw new ServiceError('plan_required');
        }
        ConcertLock::run($concertId, function () use ($userId, $concertId): void {
            $plan = self::active($userId, $concertId) ?? throw new ServiceError('plan_required');
            $at = now();
            $group = GroupRules::groupOf($userId, $concertId);
            if ($group !== null) {
                GroupNews::endMembership($group, $userId, 'left', $at);
            }
            GroupNews::cancelRequests($userId, $concertId, $at);
            $plan->status = 'withdrawn';
            $plan->touch();
            Changes::notify([$userId], ['groups', 'concerts']);
        });
    }

    /**
     * Cancelled and past concerts stay in the list, so people learn what happened to their plan.
     *
     * @return array<int, array<string, mixed>> soonest first
     */
    public static function trips(string $userId): array
    {
        $plans = Plan::query()->where('user_id', $userId)->where('status', 'active')->get()->keyBy('concert_id');
        $concerts = Concert::query()->whereKey($plans->keys())->orderBy('starts_at')->orderBy('id')->get();
        $rows = Membership::query()->where('user_id', $userId)->whereIn('concert_id', $plans->keys())
            ->whereIn('status', ['member', 'requested', 'waitlisted'])->orderBy('created_at')->orderBy('id')
            ->with('group')->get();

        // One look at the people and concerts of all these groups together.
        $views = ConcertView::many($concerts, $userId);
        $hidden = GroupAccess::hiddenAmong($rows->pluck('group_id')->all(), $userId);
        $shown = $rows->pluck('group')->reject(fn (Group $g): bool => in_array($g->id, $hidden, true))->values();
        $groups = array_column(GroupView::many(new Collection($shown->all()), $userId, array_column($views, null, 'id')), null, 'id');

        return array_map(function (array $concert) use ($plans, $rows, $groups): array {
            [$mine, $asked] = $rows->where('concert_id', $concert['id'])->partition(fn (Membership $m): bool => $m->status === 'member');

            return [
                'concert' => $concert,
                'plan' => PlanView::of($plans[$concert['id']]),
                'group' => $groups[$mine->first()?->group_id] ?? null,
                'openRequests' => $asked->map(fn (Membership $m): ?array => $groups[$m->group_id] ?? null)->filter()->values()->all(),
            ];
        }, $views);
    }
}
