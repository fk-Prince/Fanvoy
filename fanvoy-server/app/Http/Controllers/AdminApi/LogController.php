<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\Decisions;
use App\Http\Controllers\Controller;
use App\Models\Admin;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

final class LogController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        Input::page($request);
        [$admin, $action] = [$request->query('admin'), $request->query('action')];
        Input::refuse([
            'admin' => $admin === null || (is_string($admin) && Str::isUuid($admin)) ? null : 'not_valid',
            'action' => $action === null || in_array($action, Decisions::ACTIONS, true) ? null : 'not_valid',
        ]);
        $page = Decisions::page($admin, $action);

        return new JsonResponse([
            'items' => Decisions::views($page->getCollection(), $request->user()), 'page' => $page->currentPage(), 'pages' => $page->lastPage(), 'total' => $page->total(),
            'admins' => Admin::query()->orderBy('name')->orderBy('id')->get(['id', 'name'])->map(fn (Admin $a): array => ['id' => $a->id, 'name' => $a->name])->all(),
            'actions' => Decisions::ACTIONS,
        ]);
    }
}
