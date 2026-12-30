<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Matching\Suggestions;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class SuggestionController extends Controller
{
    public function __invoke(Request $request, Suggestions $suggestions, string $concertId): JsonResponse
    {
        return new JsonResponse($suggestions->for($request->user(), $concertId));
    }
}
