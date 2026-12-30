<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Safety\Blocking;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class BlockController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        return new JsonResponse(Blocking::list($request->user()->id));
    }

    public function store(Request $request, string $userId): Response
    {
        Blocking::block($request->user()->id, $userId);

        return response()->noContent();
    }

    public function destroy(Request $request, string $userId): Response
    {
        Blocking::unblock($request->user()->id, $userId);

        return response()->noContent();
    }
}
