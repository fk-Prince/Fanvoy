<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Support\ServiceError;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Runs after RequireAdminToken. */
final class RequireOwner
{
    public function handle(Request $request, Closure $next): Response
    {
        return $request->user()->isOwner() ? $next($request) : throw new ServiceError('not_allowed');
    }
}
