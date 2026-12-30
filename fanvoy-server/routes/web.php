<?php

declare(strict_types=1);

use App\Http\Controllers\Admin\ConcertController;
use App\Http\Controllers\Admin\LogController;
use App\Http\Controllers\Admin\ReportController;
use App\Http\Controllers\Admin\ReportMediaController;
use App\Http\Controllers\Admin\SignInController;
use App\Http\Controllers\Admin\SuspendedController;
use App\Http\Middleware\AdminHeaders;
use App\Http\Middleware\RequireAdmin;
use Illuminate\Support\Facades\Route;

Route::get('/', fn () => response('Fanvoy server', 200, ['Content-Type' => 'text/plain']));

Route::prefix('admin')->name('admin.')->middleware(AdminHeaders::class)->group(function (): void {
    Route::get('/sign-in', [SignInController::class, 'show'])->name('sign-in');
    Route::post('/sign-in', [SignInController::class, 'signIn']);

    Route::middleware(RequireAdmin::class)->group(function (): void {
        Route::redirect('/', '/admin/reports')->name('home');
        Route::post('/sign-out', [SignInController::class, 'signOut'])->name('sign-out');

        // Not below /reports, where it would look like a type and an id.
        Route::get('/report-media/{report}', [ReportMediaController::class, 'show'])->name('report-media');
        Route::get('/report-media/{report}/still', [ReportMediaController::class, 'still'])->name('report-media-still');

        // Every action has a page of its own that says what will happen and asks for a reason.
        Route::get('/reports', [ReportController::class, 'index'])->name('reports');
        Route::get('/reports/{type}/{id}', [ReportController::class, 'show'])->name('report');
        Route::get('/reports/{type}/{id}/{action}', [ReportController::class, 'confirm'])->name('report.action');
        Route::post('/reports/{type}/{id}/{action}', [ReportController::class, 'act']);

        Route::get('/concerts', [ConcertController::class, 'index'])->name('concerts');
        Route::get('/concerts/{concert}', [ConcertController::class, 'show'])->name('concert');
        Route::get('/concerts/{concert}/{action}', [ConcertController::class, 'confirm'])->name('concert.action');
        Route::post('/concerts/{concert}/{action}', [ConcertController::class, 'act']);

        Route::get('/suspended', [SuspendedController::class, 'index'])->name('suspended');
        Route::get('/suspended/{user}/lift', [SuspendedController::class, 'confirm'])->name('lift');
        Route::post('/suspended/{user}/lift', [SuspendedController::class, 'lift']);
        Route::get('/suspended/deleted/{label}/lift', [SuspendedController::class, 'confirmDeleted'])->name('lift-deleted')->where('label', 'deleted-user-[a-z0-9]{12}');
        Route::post('/suspended/deleted/{label}/lift', [SuspendedController::class, 'liftDeleted'])->where('label', 'deleted-user-[a-z0-9]{12}');

        Route::get('/log', [LogController::class, 'index'])->name('log');
    });
});
