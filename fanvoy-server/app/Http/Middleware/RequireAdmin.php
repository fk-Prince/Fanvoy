<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Models\Admin;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

final class RequireAdmin
{
    public function handle(Request $request, Closure $next): Response
    {
        $admin = Auth::guard('admin')->user();
        // An owner can deactivate a moderator on the website. That ends the sessions here too, and one that just began does not count.
        if ($admin instanceof Admin && $admin->deactivated_at === null) {
            return $next($request);
        }
        if ($admin !== null) {
            Auth::guard('admin')->logout();
        }

        // Signing in leads back to the page someone wanted, but never straight to a reported photo.
        return $request->routeIs('admin.report-media', 'admin.report-media-still') ? redirect()->route('admin.sign-in') : redirect()->guest(route('admin.sign-in'));
    }
}
