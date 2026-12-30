<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\AdminGroups;
use App\Domain\Admin\Lists;
use App\Http\Controllers\Controller;
use App\Support\ServiceError;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class GroupController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        Input::page($request);

        return new JsonResponse(Lists::of(AdminGroups::page(Input::choice($request, 'status', AdminGroups::STATUSES), Input::search($request)), AdminGroups::item(...)));
    }

    public function show(string $id): JsonResponse
    {
        return new JsonResponse(AdminGroups::detail(Input::uuid($id)) ?? throw new ServiceError('not_found'));
    }
}
