<?php

declare(strict_types=1);

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\IdentityController;
use App\Http\Controllers\Api\PhotoController;
use App\Http\Controllers\Api\ProfileController;
use App\Http\Controllers\Api\SettingsController;
use Illuminate\Support\Facades\Route;

Route::get('/auth/methods', [AuthController::class, 'methods']);
Route::middleware('throttle:sign-in')->group(function (): void {
    Route::post('/auth/email-code', [AuthController::class, 'emailCode']);
    Route::post('/auth/sign-up', [AuthController::class, 'signUp']);
    Route::post('/auth/sign-in', [AuthController::class, 'signIn']);
    Route::post('/auth/password/reset', [AuthController::class, 'resetPassword']);
});
Route::get('/artists', [ProfileController::class, 'artists']);
// The signature in the address is the permission; an image view cannot send a token.
Route::get('/photos/{user}/{version}', [PhotoController::class, 'show'])->name('photo');
// Called by the provider's server. The provider's own signature is the permission.
Route::post('/identity/webhook', [IdentityController::class, 'webhook']);

// The one thing a suspended person can still do, if `fanvoy.account_deletion` is on. AccountDeletion::ask() has the rule.
Route::delete('/auth/account', [AuthController::class, 'deleteAccount'])->name('account.delete')->middleware(['account:deletion', 'throttle:writes']);

Route::middleware('account')->group(function (): void {
    Route::get('/auth/session', [AuthController::class, 'session']);
    Route::get('/auth/sessions', [AuthController::class, 'sessions']);
    Route::get('/profile', [ProfileController::class, 'mine']);
    Route::get('/settings', [SettingsController::class, 'show']);

    Route::post('/profile/photo', [PhotoController::class, 'store'])->middleware('throttle:photos');

    Route::middleware('throttle:writes')->group(function (): void {
        Route::post('/auth/sign-out', [AuthController::class, 'signOut']);
        Route::put('/auth/password', [AuthController::class, 'changePassword']);
        Route::delete('/auth/sessions', [AuthController::class, 'signOutEverywhere']);
        Route::put('/profile', [ProfileController::class, 'save']);
        Route::delete('/profile/photo', [PhotoController::class, 'destroy']);
        Route::put('/settings', [SettingsController::class, 'save']);
    });

    Route::middleware('profile')->group(function (): void {
        Route::get('/users/{id}', [ProfileController::class, 'show']);
        Route::post('/profile/verification', [IdentityController::class, 'start'])->middleware('throttle:writes');
    });
});
