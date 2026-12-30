<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Models\Membership;
use App\Support\ConcertLock;
use Closure;

/** {@see ConcertLock} for every concert these people have a membership in. */
final class PeopleLock
{
    private const int TRIES = 3;

    /**
     * Which concerts to lock is only known before the lock. So it is looked up again inside, and when a new one appeared
     * in between the work is repeated with that one locked too. `$work` must therefore be safe to run twice.
     *
     * @param  array<string>  $userIds
     * @param  Closure(): void  $work
     */
    public static function run(array $userIds, Closure $work): void
    {
        for ($try = 1; $try <= self::TRIES; $try++) {
            $locked = self::concertIds($userIds);
            $missed = ConcertLock::run($locked, function () use ($userIds, $locked, $work): bool {
                $work();

                return array_diff(self::concertIds($userIds), $locked) !== [];
            });
            if (! $missed) {
                return;
            }
        }
    }

    /**
     * @param  array<string>  $userIds
     * @return array<string>
     */
    private static function concertIds(array $userIds): array
    {
        return Membership::query()->whereIn('user_id', $userIds)->distinct()->pluck('concert_id')->all();
    }
}
