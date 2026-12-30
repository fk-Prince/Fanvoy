<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\Lists;
use App\Domain\Admin\ReportViews;
use App\Domain\Safety\ReportCase;
use App\Domain\Safety\ReportQueue;
use App\Http\Controllers\Controller;
use App\Support\ServiceError;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class ReportController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        Input::page($request);
        $status = Input::choice($request, 'status', ReportQueue::STATUSES);

        return new JsonResponse([...Lists::of(ReportQueue::page($status), ReportViews::item(...)), 'counts' => ReportQueue::counts()]);
    }

    public function show(Request $request, string $type, string $id): JsonResponse
    {
        Input::page($request);

        return new JsonResponse(ReportViews::detail(self::find($type, $id), $request->user()));
    }

    public function act(Request $request, string $type, string $id, string $action): Response
    {
        $case = self::find($type, $id);
        in_array($action, ReportCase::ACTIONS, true) || throw new ServiceError('not_found');
        [$note, $seen, $person] = [Input::note($request), Input::seenAt($request), Input::text($request, 'personId')];
        Input::refuse(['personId' => $person === '' && in_array($action, ReportCase::ABOUT_A_PERSON, true) ? 'required' : null]);
        Input::decide(fn () => $case->act($request->user(), $action, $note, $seen, $person));

        return response()->noContent();
    }

    private static function find(string $type, string $id): ReportCase
    {
        return ReportCase::find($type, $id) ?? throw new ServiceError('not_found');
    }
}
