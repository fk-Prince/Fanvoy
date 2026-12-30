<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\AdminConcerts;
use App\Domain\Safety\ConcertReview;
use App\Http\Controllers\Controller;
use App\Models\Concert;
use App\Support\ServiceError;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class ConcertController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        Input::page($request);

        return new JsonResponse(AdminConcerts::list(Input::choice($request, 'filter', ConcertReview::FILTERS), Input::search($request)));
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return new JsonResponse(AdminConcerts::detail(Input::uuid($id), $request->user()) ?? throw new ServiceError('not_found'));
    }

    public function act(Request $request, string $id, string $action): Response
    {
        $id = Input::uuid($id);
        if (! in_array($action, ConcertReview::ACTIONS, true) || Concert::query()->whereKey($id)->doesntExist()) {
            throw new ServiceError('not_found');
        }
        [$note, $seen, $shown] = [Input::note($request), Input::seenAt($request), Input::text($request, 'shown')];
        Input::refuse(['shown' => $shown === '' ? 'required' : null]);
        Input::decide(fn () => ConcertReview::decide($request->user(), $id, $action, $note, $seen, $shown));

        return response()->noContent();
    }
}
