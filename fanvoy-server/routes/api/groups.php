<?php

declare(strict_types=1);

use App\Http\Controllers\Api\GroupController;
use App\Http\Controllers\Api\PlanController;
use Illuminate\Support\Facades\Route;

Route::middleware(['account', 'profile'])->group(function (): void {
    Route::get('/concerts/{concertId}/plan', [PlanController::class, 'show']);
    Route::get('/trips', [PlanController::class, 'trips']);
    Route::get('/groups/{groupId}', [GroupController::class, 'show']);

    Route::middleware('throttle:writes')->group(function (): void {
        Route::put('/concerts/{concertId}/plan', [PlanController::class, 'save']);
        Route::delete('/concerts/{concertId}/plan', [PlanController::class, 'withdraw']);
        Route::post('/concerts/{concertId}/groups', [GroupController::class, 'create']);
        Route::put('/groups/{groupId}', [GroupController::class, 'update']);
        Route::post('/groups/{groupId}/request', [GroupController::class, 'requestToJoin']);
        Route::delete('/groups/{groupId}/request', [GroupController::class, 'cancelRequest']);
        Route::post('/groups/{groupId}/requests/{membershipId}', [GroupController::class, 'respond']);
        Route::post('/groups/{groupId}/leave', [GroupController::class, 'leave']);
        Route::delete('/groups/{groupId}/members/{userId}', [GroupController::class, 'removeMember']);
        Route::post('/groups/{groupId}/organizer', [GroupController::class, 'passOrganizer']);
    });
});
