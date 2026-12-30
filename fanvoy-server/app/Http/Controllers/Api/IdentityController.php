<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Accounts\Identity\IdentityChecks;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class IdentityController extends Controller
{
    public function __construct(private readonly IdentityChecks $checks) {}

    public function start(Request $request): JsonResponse
    {
        return new JsonResponse(['url' => $this->checks->start($request->user())]);
    }

    public function webhook(Request $request): Response
    {
        $this->checks->receive($request);

        return response()->noContent();
    }
}
