<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Domain\Admin\Sessions;
use App\Models\Admin;
use App\Models\AdminToken;
use App\Support\ServiceError;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Signed in at the admin website. Only looks at `admin_tokens`, so the token of a phone is worth nothing here. */
final class RequireAdminToken
{
    private const string SESSION = 'fanvoy.admin-session';

    public function handle(Request $request, Closure $next): Response
    {
        $session = Sessions::find((string) $request->bearerToken()) ?? throw new ServiceError('not_signed_in');
        $request->attributes->set(self::SESSION, $session);
        $request->setUserResolver(fn (): Admin => $session->admin);

        return $next($request);
    }

    public static function session(Request $request): AdminToken
    {
        return $request->attributes->get(self::SESSION);
    }
}
