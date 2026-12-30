<?php

declare(strict_types=1);

use App\Http\Controllers\Api\LiveController;
use App\Http\Controllers\Api\PushTokenController;
use Illuminate\Support\Facades\Route;

Route::post('/broadcasting/auth', [LiveController::class, 'authorizeChannel'])->middleware('account');
Route::put('/push-tokens', [PushTokenController::class, 'store'])->middleware(['account', 'throttle:writes']);
