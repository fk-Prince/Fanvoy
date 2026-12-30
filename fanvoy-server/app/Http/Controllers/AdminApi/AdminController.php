<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\AdminAccounts;
use App\Domain\Admin\Lists;
use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Support\Iso;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class AdminController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        Input::page($request);

        return new JsonResponse(Lists::of(AdminAccounts::page(), fn (Admin $a): array => [
            'id' => $a->id, 'name' => $a->name, 'email' => $a->email, 'role' => $a->role, 'createdAt' => Iso::instant($a->created_at),
            'lastSeenAt' => $a->last_seen_at === null ? null : Iso::instant($a->last_seen_at), 'isActive' => $a->deactivated_at === null,
        ]));
    }

    public function deactivate(Request $request, string $id): Response
    {
        AdminAccounts::deactivate($request->user(), Input::uuid($id), Input::note($request));

        return response()->noContent();
    }

    public function activate(Request $request, string $id): Response
    {
        AdminAccounts::activate($request->user(), Input::uuid($id), Input::note($request));

        return response()->noContent();
    }
}
