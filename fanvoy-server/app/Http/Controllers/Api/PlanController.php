<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Plans\Plans;
use App\Domain\Plans\PlanView;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class PlanController extends Controller
{
    public function show(Request $request, string $concertId): JsonResponse
    {
        $plan = Plans::active($request->user()->id, $concertId);

        // JsonResponse turns a plain null into {}.
        return $plan === null ? JsonResponse::fromJsonString('null') : new JsonResponse(PlanView::of($plan));
    }

    public function save(Request $request, string $concertId): JsonResponse
    {
        return new JsonResponse(PlanView::of(Plans::save($request->user()->id, $concertId, $request->all())));
    }

    public function withdraw(Request $request, string $concertId): Response
    {
        Plans::withdraw($request->user()->id, $concertId);

        return response()->noContent();
    }

    public function trips(Request $request): JsonResponse
    {
        return new JsonResponse(Plans::trips($request->user()->id));
    }
}
