<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Http\Request;

/** Where a request comes from, for limits. Never the address itself: limits are stored, and an address is personal data. */
final class Network
{
    public static function of(Request $request): string
    {
        return hash_hmac('sha256', 'network:'.self::prefix((string) $request->ip()), (string) config('app.key'));
    }

    /** The block of addresses that one customer of a provider can easily have: the first 24 bits of IPv4, 48 of IPv6. */
    public static function wide(Request $request): string
    {
        $prefix = self::prefix((string) $request->ip());

        return hash_hmac('sha256', 'wide-network:'.substr($prefix, 0, strlen($prefix) === 4 ? 3 : 6), (string) config('app.key'));
    }

    /** IPv6 counts by its first 64 bits: every home or phone gets at least that many addresses of its own. */
    private static function prefix(string $ip): string
    {
        $bytes = (string) @inet_pton($ip);
        if (strlen($bytes) !== 16) {
            return $bytes;
        }

        // An IPv4 address written as IPv6 is still that one address.
        return str_starts_with($bytes, str_repeat("\0", 10)."\xFF\xFF") ? substr($bytes, 12) : substr($bytes, 0, 8);
    }
}
