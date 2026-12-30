<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Domain\Accounts\Passwords;
use App\Domain\Admin\SignInLimits;
use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Support\Network;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cookie;
use Illuminate\Support\Str;

final class SignInController extends Controller
{
    /** A browser that signed in before. Strangers who use up the limit of an account do not lock its moderator out there. */
    private const string KNOWN = 'moderator_browser';

    public function show(): View|RedirectResponse
    {
        return Auth::guard('admin')->check() ? redirect()->route('admin.reports') : view('admin.sign-in');
    }

    public function signIn(Request $request): RedirectResponse
    {
        $input = $request->validate(
            ['email' => ['required', 'string', 'max:255'], 'password' => ['required', 'string', 'max:255']],
            ['*' => __('admin.sign_in.missing')],
        );
        $email = Str::lower($input['email']);
        $account = SignInLimits::account($email);
        $network = Network::of($request);
        // The cookie is encrypted and signed by the framework, so it cannot be made up.
        if (SignInLimits::take($account, $network, hash_equals($account, (string) $request->cookie(self::KNOWN))) !== null) {
            return $this->refuse('throttled', $input['email']);
        }

        // Not `attempt()`: for an unknown address that only waits a fixed time, which a slow hash exceeds. That tells who is a moderator.
        $admin = Admin::query()->where('email', $email)->whereNull('deactivated_at')->first();
        if (! Passwords::matches($input['password'], $admin?->password)) {
            return $this->refuse('wrong', $input['email']);
        }
        Auth::guard('admin')->login($admin);
        SignInLimits::succeeded($account, $network);
        $request->session()->regenerate();
        Cookie::queue(self::KNOWN, $account, 60 * 24 * 90, httpOnly: true, sameSite: 'strict');

        return redirect()->intended(route('admin.reports'));
    }

    public function signOut(Request $request): RedirectResponse
    {
        Auth::guard('admin')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('admin.sign-in');
    }

    private function refuse(string $why, string $email): RedirectResponse
    {
        return redirect()->route('admin.sign-in')->withInput(['email' => $email])->withErrors(['email' => __("admin.sign_in.{$why}")]);
    }
}
