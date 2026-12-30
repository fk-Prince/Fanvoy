<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Chat\Chat;
use App\Domain\Chat\Pins;
use App\Domain\Chat\Reactions;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class ChatController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        return new JsonResponse(Chat::list($request->user()->id));
    }

    public function messages(Request $request, string $group): JsonResponse
    {
        return new JsonResponse(Chat::messages($request->user()->id, $group, $request->query('before')));
    }

    public function send(Request $request, string $group): JsonResponse
    {
        return new JsonResponse(Chat::send($request->user()->id, $group, $request->json('clientId'), $request->json('text')));
    }

    public function react(Request $request, string $group, string $message): JsonResponse
    {
        // Null takes the reaction back, so a body without the field must not look like null.
        return new JsonResponse(Reactions::set($request->user()->id, $group, $message, $request->json('emoji', false)));
    }

    public function pin(Request $request, string $group, string $message): JsonResponse
    {
        return new JsonResponse(Pins::set($request->user()->id, $group, $message, $request->json('pinned')));
    }

    public function pinned(Request $request, string $group): JsonResponse
    {
        return new JsonResponse(Pins::list($request->user()->id, $group));
    }

    public function read(Request $request, string $group): Response
    {
        Chat::markRead($request->user()->id, $group);

        return response()->noContent();
    }

    public function setMeetingPoint(Request $request, string $group): JsonResponse
    {
        return new JsonResponse(Chat::setMeetingPoint($request->user()->id, $group, $request->json()->all()));
    }

    public function clearMeetingPoint(Request $request, string $group): Response
    {
        Chat::clearMeetingPoint($request->user()->id, $group);

        return response()->noContent();
    }
}
