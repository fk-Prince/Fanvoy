<?php

declare(strict_types=1);

use App\Http\Controllers\Api\SuggestionController;
use Illuminate\Support\Facades\Route;

Route::get('/concerts/{concertId}/suggestions', SuggestionController::class)->middleware(['account', 'profile', 'throttle:suggestions']);
