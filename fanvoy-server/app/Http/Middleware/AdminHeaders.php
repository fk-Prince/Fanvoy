<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Support\MediaFiles;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** The moderator pages show text written by strangers, so the browser may run no script and load nothing from elsewhere. */
final class AdminHeaders
{
    private const array HEADERS = [
        'X-Frame-Options' => 'DENY',
        'X-Content-Type-Options' => 'nosniff',
        // The address of a report must not reach the sites that moderators open.
        'Referrer-Policy' => 'same-origin',
        'Cross-Origin-Opener-Policy' => 'same-origin',
        'X-Robots-Tag' => 'noindex, nofollow',
        'Cache-Control' => 'no-store, private',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        foreach (self::HEADERS as $name => $value) {
            $response->headers->set($name, $value);
        }
        // Reported photos and videos can be in Supabase. Then this server sends the browser there.
        $media = implode(' ', array_filter(["'self'", MediaFiles::supabaseOrigin()]));
        $response->headers->set('Content-Security-Policy', "default-src 'none'; style-src 'self'; img-src {$media}; media-src {$media}; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");

        return $response;
    }
}
