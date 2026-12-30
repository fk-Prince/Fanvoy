<?php

declare(strict_types=1);

use App\Http\Controllers\Api\ConcertController;
use Illuminate\Support\Facades\Route;

Route::get('/concerts', [ConcertController::class, 'index']);
Route::get('/concerts/places', [ConcertController::class, 'places']);
Route::get('/concerts/{id}', [ConcertController::class, 'show']);

Route::middleware(['account', 'profile', 'throttle:writes'])->group(function (): void {
    Route::post('/concerts', [ConcertController::class, 'store']);
    Route::put('/concerts/{id}', [ConcertController::class, 'update']);
});
