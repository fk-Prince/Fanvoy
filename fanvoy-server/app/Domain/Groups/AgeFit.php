<?php

declare(strict_types=1);

namespace App\Domain\Groups;

use App\Models\Group;
use App\Models\Membership;
use App\Models\Plan;
use App\Models\User;
use DateTimeInterface;

/** Age limits work both ways: the newcomer's range and every member's. Never tell anyone that this was the reason. */
final class AgeFit
{
    /** The newcomer against every member's active plan. */
    public static function fits(Group $group, User $newcomer, Plan $plan): bool
    {
        $members = Membership::query()->where('group_id', $group->id)->where('status', 'member')->select('user_id');

        return Plan::query()->where('concert_id', $group->concert_id)->where('status', 'active')
            ->whereIn('user_id', $members)->with('user')->get()
            ->every(fn (Plan $theirs): bool => self::between($newcomer, $plan, $theirs->user, $theirs));
    }

    public static function between(User $a, Plan $planOfA, User $b, Plan $planOfB): bool
    {
        return self::accepts($planOfA, $b) && self::accepts($planOfB, $a);
    }

    public static function accepts(Plan $plan, User $person): bool
    {
        if ($person->birth_date === null) {
            return false;
        }
        $age = self::ageOn($person->birth_date, now()->utc());

        return $age >= $plan->age_min && $age <= $plan->age_max;
    }

    /** Full years. A 29 February birthday counts from 1 March. */
    public static function ageOn(DateTimeInterface $birthDate, DateTimeInterface $today): int
    {
        $years = (int) $today->format('Y') - (int) $birthDate->format('Y');

        return $today->format('m-d') >= $birthDate->format('m-d') ? $years : $years - 1;
    }
}
