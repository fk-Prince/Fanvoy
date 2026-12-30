<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Domain\Accounts\Accounts;
use App\Models\User;
use App\Support\ServiceError;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Signed in and not suspended. As `account:deletion`, a suspended person passes with the token that can only delete.
 * While `fanvoy.account_deletion` is off there is no such token, and AppServiceProvider refuses older ones.
 */
final class RequireAccount
{
    public function handle(Request $request, Closure $next, string $for = ''): Response
    {
        $user = Auth::guard('sanctum')->user();
        if (! $user instanceof User) {
            throw new ServiceError('not_signed_in');
        }
        if ($user->suspended_at !== null && ! ($for === 'deletion' && Accounts::onlyDeletes($user->currentAccessToken()))) {
            throw new ServiceError('account_suspended');
        }
        Auth::shouldUse('sanctum');

        return $next($request);
    }
}
