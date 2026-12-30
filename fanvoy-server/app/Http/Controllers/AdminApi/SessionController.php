<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\AdminPasswords;
use App\Domain\Admin\Sessions;
use App\Http\Controllers\Controller;
use App\Http\Middleware\AdminApi;
use App\Http\Middleware\RequireAdminToken;
use App\Models\Admin;
use App\Models\AdminToken;
use App\Support\Iso;
use App\Support\Network;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class SessionController extends Controller
{
    public function signIn(Request $request): JsonResponse
    {
        [$email, $password] = [Input::text($request, 'email'), Input::text($request, 'password')];
        Input::refuse(['email' => $email === '' ? 'required' : (strlen($email) > 255 || ! mb_check_encoding($email, 'UTF-8') || str_contains($email, "\0") ? 'not_valid' : null), 'password' => $password === '' ? 'required' : null]);

        return self::started(Sessions::signIn($email, $password, Network::of($request), AdminApi::knowsVisitor($request)));
    }

    public function signOut(Request $request): Response
    {
        RequireAdminToken::session($request)->delete();

        return response()->noContent();
    }

    public function me(Request $request): JsonResponse
    {
        return new JsonResponse(self::admin($request->user()));
    }

    public function changePassword(Request $request): Response
    {
        $session = RequireAdminToken::session($request);
        [$current, $new] = [Input::text($request, 'currentPassword'), $request->input('newPassword')];
        Input::refuse(['currentPassword' => $current === '' ? 'required' : null, 'newPassword' => AdminPasswords::problem($new, $session->admin->email)]);
        Sessions::changePassword($session, $current, $new, Network::of($request));

        return response()->noContent();
    }

    /** @param array{token: string, session: AdminToken} $started */
    public static function started(array $started): JsonResponse
    {
        return new JsonResponse(['token' => $started['token'], 'expiresAt' => Iso::instant($started['session']->expires_at), 'admin' => self::admin($started['session']->admin)]);
    }

    /** @return array{id: string, name: string, email: string, role: string} */
    private static function admin(Admin $admin): array
    {
        return ['id' => $admin->id, 'name' => $admin->name, 'email' => $admin->email, 'role' => $admin->role];
    }
}
