<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\Lists;
use App\Domain\Admin\People;
use App\Domain\Safety\Moderation;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ServiceError;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class PeopleController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        Input::page($request);

        return new JsonResponse(Lists::of(People::page(Input::choice($request, 'status', People::STATUSES), Input::search($request)), People::item(...)));
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return new JsonResponse(People::detail(Input::uuid($id), $request->user()) ?? throw new ServiceError('not_found'));
    }

    public function suspend(Request $request, string $id): Response
    {
        $person = self::find($id);
        $note = Input::note($request);
        Input::decide(fn () => Moderation::suspend($request->user(), $person, $note));

        return response()->noContent();
    }

    public function lift(Request $request, string $id): Response
    {
        $person = self::find($id);
        $note = Input::note($request);
        Input::decide(fn () => Moderation::lift($request->user(), $person, $note));

        return response()->noContent();
    }

    public function suspended(Request $request): JsonResponse
    {
        Input::page($request);
        Input::page($request, 'deleted');

        return new JsonResponse(People::suspendedLists());
    }

    public function liftDeleted(Request $request, string $label): Response
    {
        preg_match('/^deleted-user-[a-z0-9]{12}$/D', $label) === 1 || throw new ServiceError('not_found');
        $note = Input::note($request);
        Input::decide(fn () => Moderation::liftDeleted($request->user(), $label, $note));

        return response()->noContent();
    }

    private static function find(string $id): User
    {
        return User::query()->find(Input::uuid($id)) ?? throw new ServiceError('not_found');
    }
}
