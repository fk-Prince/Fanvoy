<?php

declare(strict_types=1);

use App\Http\Controllers\AdminApi\AdminController;
use App\Http\Controllers\AdminApi\ConcertController;
use App\Http\Controllers\AdminApi\GroupController;
use App\Http\Controllers\AdminApi\InvitationController;
use App\Http\Controllers\AdminApi\LogController;
use App\Http\Controllers\AdminApi\OverviewController;
use App\Http\Controllers\AdminApi\PeopleController;
use App\Http\Controllers\AdminApi\ReportController;
use App\Http\Controllers\AdminApi\ReportMediaController;
use App\Http\Controllers\AdminApi\SessionController;
use App\Http\Middleware\RequireAdminToken;
use App\Http\Middleware\RequireOwner;
use Illuminate\Support\Facades\Route;

/** `/api/admin/v1`, see docs/ADMIN-API.md. */
Route::middleware('throttle:admin-guest')->group(function (): void {
    Route::post('/sign-in', [SessionController::class, 'signIn']);
    Route::get('/invitations/{code}', [InvitationController::class, 'show']);
    Route::post('/invitations/{code}/accept', [InvitationController::class, 'accept']);
});

Route::middleware([RequireAdminToken::class, 'throttle:admin'])->group(function (): void {
    Route::post('/sign-out', [SessionController::class, 'signOut']);
    Route::get('/me', [SessionController::class, 'me']);
    Route::put('/me/password', [SessionController::class, 'changePassword']);

    Route::get('/overview', [OverviewController::class, 'overview']);
    Route::get('/health', [OverviewController::class, 'health']);
    Route::get('/log', [LogController::class, 'index']);

    Route::get('/reports', [ReportController::class, 'index']);
    Route::get('/reports/{type}/{id}', [ReportController::class, 'show']);
    Route::post('/reports/{type}/{id}/{action}', [ReportController::class, 'act']);
    Route::get('/report-media/{report}', [ReportMediaController::class, 'show']);
    Route::get('/report-media/{report}/still', [ReportMediaController::class, 'still']);

    Route::get('/concerts', [ConcertController::class, 'index']);
    Route::get('/concerts/{id}', [ConcertController::class, 'show']);
    Route::post('/concerts/{id}/{action}', [ConcertController::class, 'act']);

    Route::get('/people', [PeopleController::class, 'index']);
    Route::get('/people/{id}', [PeopleController::class, 'show']);
    Route::post('/people/{id}/suspend', [PeopleController::class, 'suspend']);
    Route::post('/people/{id}/lift', [PeopleController::class, 'lift']);
    Route::get('/suspended', [PeopleController::class, 'suspended']);
    Route::post('/suspended/deleted/{label}/lift', [PeopleController::class, 'liftDeleted']);

    Route::get('/groups', [GroupController::class, 'index']);
    Route::get('/groups/{id}', [GroupController::class, 'show']);

    Route::middleware(RequireOwner::class)->group(function (): void {
        Route::get('/invitations', [InvitationController::class, 'index']);
        Route::post('/invitations', [InvitationController::class, 'store']);
        Route::delete('/invitations/{id}', [InvitationController::class, 'destroy']);
        Route::get('/admins', [AdminController::class, 'index']);
        Route::post('/admins/{id}/deactivate', [AdminController::class, 'deactivate']);
        Route::post('/admins/{id}/activate', [AdminController::class, 'activate']);
    });
});
