<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Accounts\AccountDeletion;
use App\Domain\Accounts\Accounts;
use App\Domain\Accounts\EmailCodes;
use App\Domain\Accounts\SignInMethods;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Network;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

final class AuthController extends Controller
{
    private const array EMAIL = ['required', 'string', 'max:254', 'email:filter'];

    private const array CHALLENGE = ['string', 'regex:/^[0-9a-f]{64}$/D'];

    private const array CODE = ['string', 'regex:/^[0-9]{6}$/D'];

    /** Not `required`: that would refuse one of only spaces. */
    private const array PASSWORD = ['present', 'string'];

    private const array DEVICE = ['nullable', 'string', 'max:255'];

    private const array PUSH_TOKEN = ['nullable', 'string', 'max:255', 'regex:/^[\x21-\x7E]+$/D'];

    public function __construct(private readonly Accounts $accounts) {}

    public function methods(): JsonResponse
    {
        return new JsonResponse(['methods' => SignInMethods::available()]);
    }

    public function emailCode(Request $request, EmailCodes $codes): JsonResponse
    {
        $input = $request->validate(['email' => self::EMAIL]);
        SignInMethods::requireCodes();

        return new JsonResponse(['challenge' => $codes->send($input['email'], Network::of($request), Network::wide($request))]);
    }

    public function signUp(Request $request): JsonResponse
    {
        $input = $this->withCode($request);

        return $this->signedIn($this->accounts->signUp($input['email'], $input['password'], $input['challenge'], $input['code']), 'password', $input['deviceName'] ?? null);
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $input = $this->withCode($request);

        return $this->signedIn($this->accounts->resetPassword($input['email'], $input['password'], $input['challenge'], $input['code']), 'password', $input['deviceName'] ?? null);
    }

    public function changePassword(Request $request): Response
    {
        $input = $request->validate(['currentPassword' => ['nullable', 'string'], 'newPassword' => self::PASSWORD, 'pushToken' => self::PUSH_TOKEN]);
        $this->accounts->changePassword($request->user(), $input['currentPassword'] ?? null, $input['newPassword'], $input['pushToken'] ?? null);

        return response()->noContent();
    }

    public function signIn(Request $request): JsonResponse
    {
        $input = $request->validate([
            'method' => ['required', 'string', Rule::in([...SignInMethods::ALL, 'email'])],
            'deviceName' => self::DEVICE,
        ]);
        $method = $input['method'];
        SignInMethods::require($method);
        if ($method === 'password') {
            $proof = $request->validate(['email' => self::EMAIL, 'password' => self::PASSWORD]);
            $user = $this->accounts->byPassword($proof['email'], $proof['password'], Network::of($request), Network::wide($request));
        } else {
            $proof = $request->validate([
                'idToken' => ['required', 'string', 'max:8192'],
                'challenge' => ['nullable', 'required_with:code', ...self::CHALLENGE], 'code' => ['nullable', 'required_with:challenge', ...self::CODE],
            ]);
            $user = $this->accounts->byProvider($method, $proof['idToken'], $proof['challenge'] ?? null, $proof['code'] ?? null);
        }

        return $this->signedIn($user, $method, $input['deviceName'] ?? null);
    }

    public function session(Request $request): JsonResponse
    {
        $user = $request->user();

        return new JsonResponse([...$this->accounts->session($user, $this->accounts->methodOf($user)), 'hasPassword' => $user->password !== null]);
    }

    public function signOut(Request $request): Response
    {
        $input = $request->validate(['pushToken' => self::PUSH_TOKEN]);
        $this->accounts->signOut($request->user(), $input['pushToken'] ?? null);

        return response()->noContent();
    }

    public function sessions(Request $request): JsonResponse
    {
        return new JsonResponse($this->accounts->sessions($request->user()));
    }

    public function signOutEverywhere(Request $request): Response
    {
        $input = $request->validate(['keepCurrent' => ['sometimes', 'boolean:strict'], 'pushToken' => self::PUSH_TOKEN]);
        $this->accounts->signOutEverywhere($request->user(), $input['keepCurrent'] ?? false, $input['pushToken'] ?? null);

        return response()->noContent();
    }

    public function deleteAccount(Request $request, AccountDeletion $deletion): Response
    {
        $deletion->ask($request->user()->id, $request->json('reason'));

        return response()->noContent();
    }

    /** @return array{email: string, password: string, challenge: string, code: string, deviceName?: ?string} */
    private function withCode(Request $request): array
    {
        return $request->validate([
            'email' => self::EMAIL, 'password' => self::PASSWORD, 'challenge' => ['required', ...self::CHALLENGE], 'code' => ['required', ...self::CODE],
            'deviceName' => self::DEVICE,
        ]);
    }

    private function signedIn(User $user, string $method, ?string $deviceName): JsonResponse
    {
        return new JsonResponse(['token' => $this->accounts->issueToken($user, $method, $deviceName), 'session' => $this->accounts->session($user, $method)]);
    }
}
