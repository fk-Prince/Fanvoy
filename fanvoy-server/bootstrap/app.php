<?php

declare(strict_types=1);

use App\Http\Middleware\AdminApi;
use App\Http\Middleware\RequireAccount;
use App\Http\Middleware\RequireProfile;
use App\Http\Middleware\TrustedProxies;
use App\Support\DatabaseErrors;
use App\Support\ServiceError;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\PostTooLargeException;
use Illuminate\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        then: function (): void {
            // One file per module.
            foreach (glob(__DIR__.'/../routes/api/*.php') ?: [] as $file) {
                Route::middleware('api')->prefix('api/v1')->group($file);
            }
            // Not one of those: other tokens, other limits and no CORS.
            Route::middleware(AdminApi::class)->prefix('api/admin/v1')->group(__DIR__.'/../routes/admin-api.php');
        },
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias(['account' => RequireAccount::class, 'profile' => RequireProfile::class]);
        $middleware->replace(TrustProxies::class, TrustedProxies::class);
        $middleware->throttleApi('api');
        // As `password`, which the framework knows: never trimmed, and below never put into a session.
        $middleware->trimStrings(except: ['currentPassword', 'newPassword']);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->dontReport(ServiceError::class);
        $exceptions->dontFlash(['currentPassword', 'newPassword']);
        // `false` ends the reporting. Anything else is logged as usual.
        $exceptions->report(fn (Throwable $error): ?bool => DatabaseErrors::log($error) ? false : null);
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
        // The app knows codes, not sentences, and must never see why the server failed.
        $exceptions->render(function (Throwable $error, Request $request) {
            if (! $request->is('api/*') || $error instanceof ServiceError) {
                return null;
            }

            return (new ServiceError(match (true) {
                $error instanceof ValidationException => 'invalid',
                $error instanceof AuthenticationException => 'not_signed_in',
                // More than PHP takes, so nothing of it was read. Only here can that be nothing but a video.
                $error instanceof PostTooLargeException && $request->is('api/v1/groups/*/media') => 'media_too_large',
                $error instanceof HttpExceptionInterface => match ($error->getStatusCode()) {
                    401 => 'not_signed_in', 403 => 'not_allowed', 404, 405 => 'not_found', 413, 415, 422 => 'invalid',
                    429 => 'too_many_attempts', default => 'unknown',
                },
                default => 'unknown',
            }))->render();
        });
    })
    // Not from a route file: those are not read when routes are cached, and then nobody could listen.
    ->booted(function (): void {
        require __DIR__.'/../routes/channels.php';
    })->create();
