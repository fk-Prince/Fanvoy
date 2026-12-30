<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Groups\Groups;
use App\Http\Controllers\Controller;
use App\Support\ServiceError;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class GroupController extends Controller
{
    public function create(Request $request, string $concertId): JsonResponse
    {
        return new JsonResponse(Groups::create($request->user(), $concertId, $request->input('name'), $request->input('maximumMembers')));
    }

    public function show(Request $request, string $groupId): JsonResponse
    {
        return new JsonResponse(Groups::get($request->user(), $groupId));
    }

    public function update(Request $request, string $groupId): JsonResponse
    {
        return new JsonResponse(Groups::update($request->user(), $groupId, $request->input('name'), $request->input('maximumMembers')));
    }

    public function requestToJoin(Request $request, string $groupId): JsonResponse
    {
        return new JsonResponse(Groups::requestToJoin($request->user(), $groupId, $request->input('note')));
    }

    public function cancelRequest(Request $request, string $groupId): JsonResponse
    {
        $view = Groups::cancelRequest($request->user(), $groupId);

        // JsonResponse turns a plain null into {}.
        return $view === null ? JsonResponse::fromJsonString('null') : new JsonResponse($view);
    }

    public function respond(Request $request, string $groupId, string $membershipId): JsonResponse
    {
        $accept = $request->input('accept');
        if (! is_bool($accept)) {
            throw new ServiceError('invalid');
        }

        return new JsonResponse(Groups::respond($request->user(), $groupId, $membershipId, $accept));
    }

    public function leave(Request $request, string $groupId): Response
    {
        Groups::leave($request->user(), $groupId);

        return response()->noContent();
    }

    public function removeMember(Request $request, string $groupId, string $userId): JsonResponse
    {
        return new JsonResponse(Groups::removeMember($request->user(), $groupId, $userId));
    }

    public function passOrganizer(Request $request, string $groupId): JsonResponse
    {
        return new JsonResponse(Groups::passOrganizer($request->user(), $groupId, $request->input('userId')));
    }
}
