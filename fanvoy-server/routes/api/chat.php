<?php

declare(strict_types=1);

use App\Http\Controllers\Api\ChatController;
use App\Http\Controllers\Api\ChatMediaController;
use Illuminate\Support\Facades\Route;

// The signature in the address says who asks; an image or video view cannot send a token.
Route::get('/media/{message}/{viewer}/{file}', [ChatMediaController::class, 'show'])->whereUuid(['message', 'viewer'])->name('chat-media')
    // Not the general limit: without a token that one counts everybody on a network together.
    ->withoutMiddleware('throttle:api')->middleware('throttle:media-files');

Route::middleware(['account', 'profile'])->group(function (): void {
    Route::get('/chats', [ChatController::class, 'index']);

    Route::prefix('/groups/{group}')->whereUuid('group')->group(function (): void {
        Route::get('/messages', [ChatController::class, 'messages']);
        Route::get('/pinned', [ChatController::class, 'pinned']);
        Route::post('/messages', [ChatController::class, 'send'])->middleware('throttle:messages');
        Route::post('/media', [ChatMediaController::class, 'store'])->middleware('throttle:media');

        Route::middleware('throttle:writes')->group(function (): void {
            Route::post('/read', [ChatController::class, 'read']);
            Route::put('/messages/{message}/reaction', [ChatController::class, 'react'])->whereUuid('message');
            Route::put('/messages/{message}/pin', [ChatController::class, 'pin'])->whereUuid('message');
            Route::put('/meeting-point', [ChatController::class, 'setMeetingPoint']);
            Route::delete('/meeting-point', [ChatController::class, 'clearMeetingPoint']);
        });
    });
});
