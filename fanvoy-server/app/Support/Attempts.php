<?php

declare(strict_types=1);

namespace App\Support;

use Closure;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Counts one try against several limits at once. A limit is its key, how many, and in how many seconds.
 *
 * Two names mean something. `address` is the limit of one address or account over all networks. `known`, in front of it
 * and never full itself, tells whether this block of networks tried that address before. If it did not, it still gets a try
 * up to `$addressAtMost`, so that strangers who use up the limit do not lock the owner out.
 */
final class Attempts
{
    /**
     * Counts one more, or refuses. What is refused does not count anywhere, so trying again and again keeps nobody else out.
     *
     * @param  array<string, array{string, int, int}>  $limits
     * @param  ?Closure(string, int): void  $whenFull  gets the name and the number of the limit that refuses
     */
    public static function take(array $limits, int $addressAtMost = 0, ?Closure $whenFull = null): void
    {
        $counts = [];
        foreach ($limits as $name => [$key, $most, $seconds]) {
            // `hit` counts first and answers with the count, so requests at the same moment cannot both pass.
            $counts[$name] = RateLimiter::hit($key, $seconds);
            if ($name === 'address' && $counts['known'] === 1) {
                $most = $addressAtMost;
            }
            if ($counts[$name] <= $most) {
                continue;
            }
            $whenFull === null || $whenFull($name, $most);
            self::giveBack(array_intersect_key($limits, $counts));
            if (isset($limits['known']) && RateLimiter::attempts($limits['known'][0]) < 1) {
                unset($limits['address']); // Not what keeps this network waiting.
            }
            $full = array_filter($limits, fn (array $limit): bool => RateLimiter::attempts($limit[0]) >= $limit[1]);
            $wait = max(1, RateLimiter::availableIn($key), ...array_values(array_map(fn (array $limit): int => RateLimiter::availableIn($limit[0]), $full)));
            throw new ServiceError('too_many_attempts', ['retryAfter' => $wait]);
        }
    }

    /** @param array<string, array{string, int, int}> $limits */
    public static function giveBack(array $limits): void
    {
        foreach ($limits as [$key, , $seconds]) {
            // At nothing it starts anew. Otherwise a refused try would already begin the minute or the hour.
            if (RateLimiter::decrement($key, $seconds) <= 0) {
                RateLimiter::clear($key);
            }
        }
    }
}
