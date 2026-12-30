<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * For every address of the admin API, also those without a token. The website's server calls from one address, so it says
 * for which visitor it does, and proves with a shared secret that it is that website. Anyone else is not believed.
 */
final class AdminApi
{
    public const string KEY = 'X-Fanvoy-Site-Key';

    public const string VISITOR = 'X-Fanvoy-Visitor';

    private const int SHORTEST_KEY = 32;

    /** Set on the request when the address in it is the visitor's own. */
    private const string TRUSTED = 'fanvoy.visitor';

    private const array HEADERS = [
        'Cache-Control' => 'no-store, private',
        'X-Content-Type-Options' => 'nosniff',
        'X-Robots-Tag' => 'noindex, nofollow',
        'Referrer-Policy' => 'no-referrer',
        'Content-Security-Policy' => "default-src 'none'; frame-ancestors 'none'",
    ];

    public function handle(Request $request, Closure $next): Response
    {
        $visitor = (string) $request->headers->get(self::VISITOR);
        if (self::isWebsite($request) && filter_var($visitor, FILTER_VALIDATE_IP) !== false) {
            // From here on every limit counts for the visitor. App\Support\Network reads nothing else.
            $request->server->set('REMOTE_ADDR', $visitor);
            // Written by a proxy in front of this server, about the website. It would count again if the visitor's own address
            // were in TRUSTED_PROXIES.
            $request->headers->remove('X-Forwarded-For');
            $request->attributes->set(self::TRUSTED, true);
        }
        $response = $next($request);
        foreach (self::HEADERS as $name => $value) {
            $response->headers->set($name, $value);
        }

        return $response;
    }

    /** Whether the network of this request is the one of the person behind it, and not of a website that did not say. */
    public static function knowsVisitor(Request $request): bool
    {
        return $request->attributes->getBoolean(self::TRUSTED);
    }

    private static function isWebsite(Request $request): bool
    {
        $key = (string) config('fanvoy.admin.site_key');

        return strlen($key) >= self::SHORTEST_KEY && hash_equals($key, (string) $request->headers->get(self::KEY));
    }
}
