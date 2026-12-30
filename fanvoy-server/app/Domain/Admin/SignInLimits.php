<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use Illuminate\Support\Facades\RateLimiter;
use SensitiveParameter;

/** How often someone may try to sign in as a moderator, on the pages at /admin and on the website together. */
final class SignInLimits
{
    private const int PER_ADDRESS = 5;

    /** So that trying one password on many addresses is slow too. */
    private const int PER_NETWORK = 20;

    /** From everywhere together, in ten minutes. */
    private const int PER_ACCOUNT = 20;

    /** Stands for the address in keys, cookies and limits. */
    public static function account(#[SensitiveParameter] string $email): string
    {
        return hash_hmac('sha256', "moderator:{$email}", (string) config('app.key'));
    }

    /**
     * Counts one more try.
     *
     * @param  bool  $isKnown  this moderator signed in from here before, so strangers who use up the limit of the account do not count
     * @return ?int null when it may go on, or the seconds to wait
     */
    public static function take(string $account, string $network, bool $isKnown): ?int
    {
        $limits = [[self::byAddress($account, $network), self::PER_ADDRESS, 60], ["admin-sign-in:{$network}", self::PER_NETWORK, 60]];
        if (! $isKnown) {
            $limits[] = ["admin-sign-in:{$account}", self::PER_ACCOUNT, 600];
        }
        foreach ($limits as [$key, $most, $seconds]) {
            // Counted first, so that tries at the same moment cannot all pass.
            if (RateLimiter::hit($key, $seconds) > $most) {
                return max(1, RateLimiter::availableIn($key));
            }
        }

        return null;
    }

    public static function succeeded(string $account, string $network): void
    {
        RateLimiter::clear(self::byAddress($account, $network));
    }

    /** All the wrong tries before a password was reset. What one network did in the last minute still counts. */
    public static function forget(string $account): void
    {
        RateLimiter::clear("admin-sign-in:{$account}");
    }

    private static function byAddress(string $account, string $network): string
    {
        return "admin-sign-in:{$account}:{$network}";
    }
}
