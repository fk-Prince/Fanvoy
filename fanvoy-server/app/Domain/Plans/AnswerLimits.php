<?php

declare(strict_types=1);

namespace App\Domain\Plans;

use App\Domain\Groups\AgeFit;
use App\Domain\Groups\GroupRules;
use App\Domain\Safety\PeopleLock;
use App\Models\Membership;
use App\Models\Plan;
use App\Models\User;
use App\Support\Changes;
use App\Support\Iso;
use App\Support\ServiceError;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Which groups someone is shown depends on hidden facts of the members: their age, gender and budget. By changing the own
 * answers again and again and looking what appears, those facts could be worked out. So such changes are few.
 */
final class AnswerLimits
{
    private const int WINDOW_DAYS = 30;

    /** For a plan that is filled in and not saved yet. The caller holds the lock of the concert. */
    public static function beforeSaving(Plan $plan): void
    {
        foreach (self::changed($plan) as $kind) {
            self::count($plan->user_id, $kind);
        }
    }

    /**
     * Saves a profile and counts a new gender or birth date. When there were too many, nothing is saved.
     *
     * @param  Closure(): ?User  $save  may run twice; null when the profile was refused, which must stay stored
     */
    public static function whileSaving(User $user, Closure $save): ?User
    {
        [$before, $saved] = [null, null];
        // Another age changes which groups someone fits in, so nobody may let them in meanwhile.
        PeopleLock::run([$user->id], function () use ($user, $save, &$before, &$saved): void {
            self::takeTurns($user->id);
            // As stored now: another run after a rollback counts again, one after a commit does not.
            $stored = User::query()->find($user->id);
            $before ??= $stored;
            $saved = $save();
            if ($saved === null || $before === null || ! $before->hasProfile()) {
                return;
            }
            if ($stored->gender !== $saved->gender) {
                self::count($user->id, 'gender');
            }
            if (Iso::date($stored->birth_date) !== Iso::date($saved->birth_date)) {
                self::count($user->id, 'birth_date');
            }
            if (Iso::date($before->birth_date) !== Iso::date($saved->birth_date)) {
                self::fitAgain($before, $saved);
            }
        });

        return $saved;
    }

    /** What an age decided is decided again after it changed. */
    private static function fitAgain(User $before, User $now): void
    {
        $rows = Membership::query()->where('user_id', $now->id)->whereIn('status', ['member', 'requested', 'waitlisted'])
            ->whereHas('group', fn (Builder $q) => $q->where('status', '<>', 'closed'))
            ->whereHas('group.concert', fn (Builder $q) => $q->where('ends_at', '>', now()))->with('group')->get();
        [$joined, $asked] = $rows->partition(fn (Membership $m): bool => $m->status === 'member');
        $today = now()->utc();
        $isOtherAge = AgeFit::ageOn($before->birth_date, $today) !== AgeFit::ageOn($now->birth_date, $today);
        // For every group with others in it, also when the new age would fit. Refusing only when it does not would tell a
        // member the others' limits.
        if ($isOtherAge && Membership::query()->whereIn('group_id', $joined->pluck('group_id'))->where('status', 'member')->where('user_id', '<>', $now->id)->exists()) {
            throw new ServiceError('leave_group_first');
        }
        foreach ($asked as $request) {
            $plan = Plans::active($now->id, $request->concert_id);
            if ($plan === null || ! AgeFit::fits($request->group, $now, $plan)) {
                GroupRules::move($request, 'left', now());
                Changes::notify([$request->group->organizer_id, $now->id], ['groups']);
            }
        }
    }

    /** @return list<string> */
    private static function changed(Plan $plan): array
    {
        if ($plan->exists) {
            // A withdrawn plan is still there, so leaving and coming back is no way around this.
            return array_keys(array_filter([
                'age_limits' => $plan->isDirty(['age_min', 'age_max']),
                'budget' => $plan->isDirty(['budget_minor', 'budget_currency']),
                'room' => $plan->isDirty(['room_type', 'room_gender']),
                'section' => $plan->isDirty('ticket_section'),
                'origin' => $plan->isDirty(['origin_city', 'origin_country']),
            ]));
        }
        // The first plan is free, and so are most first answers for every concert, which really differ. Age limits
        // are about the person: other ones for each new concert would be as good as changing them.
        $mine = Plan::query()->where('user_id', $plan->user_id)->get(['age_min', 'age_max']);
        $isKnown = $mine->isEmpty() || $mine->contains(fn (Plan $p): bool => $p->age_min === $plan->age_min && $p->age_max === $plan->age_max);

        return $isKnown ? [] : ['age_limits'];
    }

    private static function count(string $userId, string $kind): void
    {
        self::takeTurns($userId);
        $changes = fn () => DB::table('answer_changes')->where('user_id', $userId)->where('kind', $kind);
        $since = fn (int $days): string => now()->subDays($days)->format('Y-m-d H:i:s.vP');
        ['day' => $perDay, 'month' => $perMonth] = config("fanvoy.answer_changes.{$kind}");

        $changes()->where('created_at', '<=', $since(self::WINDOW_DAYS))->delete();
        if ($changes()->count() >= $perMonth || $changes()->where('created_at', '>', $since(1))->count() >= $perDay) {
            throw new ServiceError('too_many_changes');
        }
        DB::table('answer_changes')->insert(['user_id' => $userId, 'kind' => $kind, 'created_at' => $since(0)]);
    }

    /** Plans for two concerts can be saved at once, and must not both take the last change. */
    private static function takeTurns(string $userId): void
    {
        DB::table('users')->where('id', $userId)->lock('for no key update')->value('id');
    }
}
