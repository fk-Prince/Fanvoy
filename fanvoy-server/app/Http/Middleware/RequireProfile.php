<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Support\ServiceError;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Runs after `account`. */
final class RequireProfile
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! $request->user()?->hasProfile()) {
            throw new ServiceError('profile_required');
        }

        return $next($request);
    }
}
