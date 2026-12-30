<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\AdminPasswords;
use App\Domain\Admin\Invitations;
use App\Domain\Admin\Lists;
use App\Domain\Admin\Sessions;
use App\Http\Controllers\Controller;
use App\Http\Middleware\AdminApi;
use App\Models\Admin;
use App\Models\AdminInvitation;
use App\Support\Iso;
use App\Support\Network;
use App\Support\PersonText;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class InvitationController extends Controller
{
    public function show(string $code): JsonResponse
    {
        $found = Invitations::find($code);

        return new JsonResponse(['role' => $found->role, 'email' => $found->email, 'expiresAt' => Iso::instant($found->expires_at)]);
    }

    public function accept(Request $request, string $code): JsonResponse
    {
        $invitation = Invitations::find($code);
        $password = $request->input('password');
        Input::refuse(['name' => Input::nameProblem($request), 'password' => AdminPasswords::problem($password, $invitation->email)]);

        $started = Invitations::accept($code, (string) PersonText::required(Input::text($request, 'name'), 80), $password);
        if (AdminApi::knowsVisitor($request)) {
            Sessions::rememberNetwork($invitation->email, Network::of($request));
        }

        return SessionController::started($started);
    }

    public function index(Request $request): JsonResponse
    {
        Input::page($request);

        return new JsonResponse(Lists::of(Invitations::page(), fn (AdminInvitation $i): array => [
            'id' => $i->id, 'email' => $i->email, 'role' => $i->role, 'createdAt' => Iso::instant($i->created_at), 'expiresAt' => Iso::instant($i->expires_at),
            'invitedBy' => $i->inviter?->name,
        ]));
    }

    public function store(Request $request): JsonResponse
    {
        $email = Input::email($request);
        $role = Input::text($request, 'role');
        Input::refuse(['role' => $role === '' ? 'required' : (in_array($role, Admin::ROLES, true) ? null : 'not_valid')]);
        ['invitation' => $made, 'code' => $code] = Invitations::make($request->user(), $email, $role, Input::optionalNote($request));

        return new JsonResponse(['id' => $made->id, 'email' => $made->email, 'role' => $made->role, 'expiresAt' => Iso::instant($made->expires_at), 'code' => $code]);
    }

    public function destroy(Request $request, string $id): Response
    {
        Invitations::withdraw($request->user(), Input::uuid($id), Input::optionalNote($request));

        return response()->noContent();
    }
}
