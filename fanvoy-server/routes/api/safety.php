<?php

declare(strict_types=1);

use App\Http\Controllers\Api\BlockController;
use App\Http\Controllers\Api\ReportController;
use Illuminate\Support\Facades\Route;

Route::middleware(['account', 'profile'])->group(function (): void {
    Route::get('/blocks', [BlockController::class, 'index']);
    Route::put('/blocks/{userId}', [BlockController::class, 'store'])->middleware('throttle:writes');
    Route::delete('/blocks/{userId}', [BlockController::class, 'destroy'])->middleware('throttle:writes');
    Route::post('/reports', [ReportController::class, 'store'])->middleware('throttle:reports');
});
