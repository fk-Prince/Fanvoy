<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Illuminate\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;

/**
 * Believes what a proxy says about the visitor only when it is named in TRUSTED_PROXIES. Everyone else could make up an
 * address, and with it get around every limit per network. Nobody is trusted by default, also not on hosts the framework knows.
 */
final class TrustedProxies extends TrustProxies
{
    /** A range wider than this holds strangers too. */
    private const int WIDEST_IPV4 = 8;

    private const int WIDEST_IPV6 = 16;

    /** Not the host, port or prefix: many proxies pass those on as the visitor sent them. The proxy must keep `Host`. */
    protected $headers = Request::HEADER_X_FORWARDED_FOR | Request::HEADER_X_FORWARDED_PROTO;

    protected function setTrustedProxyIpAddresses(Request $request): void
    {
        $this->setTrustedProxyIpAddressesToSpecificIps($request, self::accepted());
    }

    /** @return list<string> */
    public static function accepted(): array
    {
        return array_values(array_filter(config('fanvoy.trusted_proxies'), self::isNarrow(...)));
    }

    /** What is in the setting and does not count: "*", names, typing errors and ranges that are too wide. @return list<string> */
    public static function refused(): array
    {
        return array_values(array_diff(config('fanvoy.trusted_proxies'), self::accepted()));
    }

    private static function isNarrow(string $entry): bool
    {
        [$ip, $bits] = [...explode('/', $entry, 2), null];
        $isIpv4 = filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false;
        if (! $isIpv4 && filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) === false) {
            return false;
        }

        return $bits === null
            || (ctype_digit($bits) && (int) $bits >= ($isIpv4 ? self::WIDEST_IPV4 : self::WIDEST_IPV6) && (int) $bits <= ($isIpv4 ? 32 : 128));
    }
}
