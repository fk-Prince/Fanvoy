<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\User;
use App\Support\Iso;
use App\Support\Limits;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use SensitiveParameter;

/**
 * Deleting the account and signing up again does not start limits anew: the wait after an answer under 18, what counts
 * per day or month, and the answers of groups. Only what is still running is stored, under one-way fingerprints of the
 * sign-ins, and only until it ends. When nothing is running, nothing is stored.
 *
 * Bringing it back twice changes nothing, because someone can come back with one sign-in and add another later.
 */
final class KeptLimits
{
    private const string TABLE = 'kept_limits';

    /** Tables that hold one row for each time something was done, and for how many days it counts. */
    private const array COUNTED = ['daily_actions' => 1, 'answer_changes' => 30];

    /** Call inside the transaction that deletes the account, after leaving the groups and before its rows are gone. */
    public static function keep(User $user): void
    {
        $running = [...self::wait($user), ...self::counted($user->id), ...self::perHourOrDay($user->id), ...self::groups($user->id)];
        if ($running === []) {
            return;
        }
        $rows = [];
        foreach (self::fingerprints(['email' => $user->email, 'google' => $user->google_id, 'apple' => $user->apple_id]) as $fingerprint) {
            foreach ($running as [$kind, $data, $endsAt]) {
                $rows[] = ['fingerprint' => $fingerprint, 'kind' => $kind, 'data' => json_encode($data), 'ends_at' => Iso::instant($endsAt)];
            }
        }
        foreach (array_chunk($rows, 500) as $some) {
            DB::table(self::TABLE)->insert($some);
        }
    }

    /**
     * Call where {@see SuspensionFingerprints::meet()} is called, for the same reasons.
     *
     * @param  array<'email'|'google'|'apple', ?string>  $identities
     */
    public static function restore(User $user, #[SensitiveParameter] array $identities): void
    {
        if (! DB::table(self::TABLE)->exists()) {
            return;
        }
        $mine = fn (): Builder => DB::table(self::TABLE)->whereIn('fingerprint', self::fingerprints($identities));
        $rows = $mine()->where('ends_at', '>', Iso::instant(now()))->orderBy('id')->lockForUpdate()->get()
            ->map(fn (object $row): array => [$row->kind, json_decode($row->data, true), Carbon::parse($row->ends_at)]);
        $mine()->delete();
        foreach ($rows as [$kind, $data, $endsAt]) {
            match ($kind) {
                'wait' => self::bringWait($user, $endsAt),
                'limiter' => Limits::bring($user->id, $data['key'], $data['times'], $endsAt),
                'group' => null,
                default => self::bringTimes($user->id, $kind, $data),
            };
        }
        self::bringGroups($user->id, $rows->where(0, 'group')->pluck(1));
    }

    public static function erase(): void
    {
        DB::table(self::TABLE)->where('ends_at', '<=', Iso::instant(now()))->delete();
    }

    /** @return list<array{string, array<string, mixed>, Carbon}> */
    private static function wait(User $user): array
    {
        return Profiles::isRefused($user) ? [['wait', [], $user->profile_refused_until]] : [];
    }

    private static function bringWait(User $user, Carbon $endsAt): void
    {
        if ($user->profile_refused_until === null || $user->profile_refused_until->lt($endsAt)) {
            $user->forceFill(['profile_refused_until' => $endsAt])->save();
        }
    }

    /** @return list<array{string, array<string, mixed>, Carbon}> */
    private static function counted(string $userId): array
    {
        $kept = [];
        foreach (self::COUNTED as $table => $days) {
            $rows = DB::table($table)->where('user_id', $userId)->where('created_at', '>', Iso::instant(now()->subDays($days)))->orderBy('created_at')->get(['kind', 'created_at']);
            foreach ($rows->groupBy('kind') as $what => $times) {
                $kept[] = self::times($table, (string) $what, $times->pluck('created_at'), $days);
            }
        }
        // The concerts themselves stop saying who added them.
        $added = Concert::query()->where('added_by', $userId)->where('created_at', '>', Iso::instant(now()->subDay()))->orderBy('created_at')->pluck('created_at');

        return $added->isEmpty() ? $kept : [...$kept, self::times('daily_actions', 'concert', $added, 1)];
    }

    /**
     * @param  Collection<int, mixed>  $times  oldest first
     * @return array{string, array<string, mixed>, Carbon}
     */
    private static function times(string $table, string $what, Collection $times, int $days): array
    {
        $times = $times->map(fn (mixed $time): Carbon => Carbon::parse($time));

        return [$table, ['what' => $what, 'times' => $times->map(Iso::instant(...))->all()], $times->last()->copy()->addDays($days)];
    }

    /** @param array{what: string, times: array<string>} $data */
    private static function bringTimes(string $userId, string $table, array $data): void
    {
        $mine = fn (): Builder => DB::table($table)->where('user_id', $userId)->where('kind', $data['what']);
        $known = $mine()->pluck('created_at')->map(fn (string $time): string => Iso::instant(Carbon::parse($time)))->all();
        foreach (array_diff($data['times'], $known) as $time) {
            DB::table($table)->insert(['user_id' => $userId, 'kind' => $data['what'], 'created_at' => $time]);
        }
    }

    /** @return list<array{string, array<string, mixed>, Carbon}> */
    private static function perHourOrDay(string $userId): array
    {
        return array_map(fn (array $limit): array => ['limiter', ['key' => $limit[0], 'times' => $limit[1]], $limit[2]], Limits::running($userId));
    }

    /**
     * Until the concert is over: how often this person asked a group and was declined, and whether they were removed.
     *
     * @return list<array{string, array<string, mixed>, Carbon}>
     */
    private static function groups(string $userId): array
    {
        return Membership::query()->where('user_id', $userId)->with('group.concert')
            ->whereHas('group', fn ($q) => $q->where('status', '<>', 'closed')->whereHas('concert', fn ($c) => $c->where('ends_at', '>', Iso::instant(now()))))->get()
            ->map(function (Membership $m): ?array {
                $removedAt = $m->lastChangeTo('removed');
                if ($m->times_requested === 0 && $m->times_declined === 0 && $removedAt === null && $m->status !== 'removed') {
                    return null;
                }

                return ['group', [
                    'group' => $m->group_id, 'status' => in_array($m->status, ['declined', 'removed'], true) ? $m->status : 'left',
                    'requested' => $m->times_requested, 'declined' => $m->times_declined,
                    'declinedAt' => $m->declined_at === null ? null : Iso::instant($m->declined_at),
                    'removedAt' => $removedAt === null ? null : Iso::instant($removedAt),
                ], $m->group->concert->ends_at];
            })->filter()->values()->all();
    }

    /** @param Collection<int, array<string, mixed>> $kept */
    private static function bringGroups(string $userId, Collection $kept): void
    {
        // Held, so that none is deleted before its row is written.
        $concerts = Group::query()->whereKey($kept->pluck('group')->unique())->orderBy('id')->lock('for key share')->pluck('concert_id', 'id');
        foreach ($kept->sortBy('group') as $one) {
            if (! $concerts->has($one['group'])) {
                continue;
            }
            $row = Membership::query()->where('group_id', $one['group'])->where('user_id', $userId)->lockForUpdate()->first()
                ?? new Membership(['group_id' => $one['group'], 'user_id' => $userId, 'concert_id' => $concerts[$one['group']], 'status' => $one['status']]);
            $row->times_requested = max($row->times_requested, $one['requested']);
            $row->times_declined = max($row->times_declined, $one['declined']);
            $declinedAt = $one['declinedAt'] === null ? null : Carbon::parse($one['declinedAt']);
            if ($declinedAt !== null && ($row->declined_at === null || $row->declined_at->lt($declinedAt))) {
                $row->declined_at = $declinedAt;
            }
            if ($one['removedAt'] !== null && $row->lastChangeTo('removed') === null) {
                // In front, because what this account did itself came later.
                $row->history = [['status' => 'removed', 'at' => $one['removedAt']], ...$row->history];
            }
            $row->save();
        }
    }

    /**
     * @param  array<string, ?string>  $identities
     * @return array<string>
     */
    private static function fingerprints(#[SensitiveParameter] array $identities): array
    {
        // Not the same as those of suspensions and blocks, so that the two tables cannot be laid side by side.
        return SuspensionFingerprints::of($identities, 'limits');
    }
}
