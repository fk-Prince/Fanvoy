<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Accounts\Passwords;
use App\Models\Admin;
use App\Models\AdminToken;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use SensitiveParameter;

/** Who is signed in at the admin website. */
final class Sessions
{
    /** So that a program that looks for leaked secrets finds it, and nobody takes it for the token of a phone. */
    private const string START = 'fva_';

    /** Using a session is written down at most this often. */
    private const int SECONDS_BETWEEN_WRITES = 60;

    /** How long a network from which an admin signed in is remembered. */
    private const int KNOWN_DAYS = 90;

    /**
     * An unknown address, a wrong password and a deactivated admin look the same and take the same work.
     *
     * @param  bool  $isOwnNetwork  whether `$network` is the person's own, or one that all visitors of the website share
     * @return array{token: string, session: AdminToken}
     */
    public static function signIn(#[SensitiveParameter] string $email, #[SensitiveParameter] string $password, string $network, bool $isOwnNetwork): array
    {
        $email = Str::lower($email);
        $account = SignInLimits::account($email);
        $wait = SignInLimits::take($account, $network, $isOwnNetwork && Cache::has(self::knownKey($account, $network)));
        if ($wait !== null) {
            throw new ServiceError('too_many_attempts', ['retryAfter' => $wait]);
        }
        $admin = Admin::query()->where('email', $email)->whereNull('deactivated_at')->first();
        if (! Passwords::matches($password, $admin?->password)) {
            throw new ServiceError('credentials_wrong');
        }
        $started = self::start($admin) ?? throw new ServiceError('credentials_wrong');
        SignInLimits::succeeded($account, $network);
        if ($isOwnNetwork) {
            self::rememberNetwork($email, $network);
        }

        return $started;
    }

    /** From here strangers who use up the limit of the account do not lock this admin out. Only for a person's own network. */
    public static function rememberNetwork(#[SensitiveParameter] string $email, string $network): void
    {
        Cache::put(self::knownKey(SignInLimits::account($email), $network), true, now()->addDays(self::KNOWN_DAYS));
    }

    /**
     * @param  Admin  $admin  as it was when its password was checked
     * @return ?array{token: string, session: AdminToken} null when it was deactivated or got another password meanwhile
     */
    public static function start(Admin $admin): ?array
    {
        return DB::transaction(function () use ($admin): ?array {
            // Whoever deactivates them or changes the password ends the sessions there are. This one must not slip in after that.
            $now = Admin::query()->lockForUpdate()->find($admin->id);
            if ($now === null || $now->deactivated_at !== null || ! hash_equals($admin->password, $now->password)) {
                return null;
            }
            self::erase();
            $token = self::START.bin2hex(random_bytes(32));
            $session = AdminToken::query()->create([
                'admin_id' => $now->id, 'token_hash' => self::hash($token), 'last_used_at' => now(), 'expires_at' => now()->addHours(config('fanvoy.admin.token_hours')),
            ]);
            $now->update(['last_seen_at' => now()]);

            return ['token' => $token, 'session' => $session->setRelation('admin', $now)];
        });
    }

    public static function find(#[SensitiveParameter] string $token): ?AdminToken
    {
        if (preg_match('/^'.self::START.'[0-9a-f]{64}$/D', $token) !== 1) {
            return null;
        }
        $session = AdminToken::query()->with('admin')->where('token_hash', self::hash($token))
            ->where('expires_at', '>', Iso::instant(now()))->where('last_used_at', '>', self::idleSince())->first();
        if ($session === null || $session->admin->deactivated_at !== null) {
            return null;
        }
        if ($session->last_used_at->lte(now()->subSeconds(self::SECONDS_BETWEEN_WRITES))) {
            // Not `save`: a session that was ended at this moment must not come back.
            AdminToken::query()->whereKey($session->id)->update(['last_used_at' => Iso::instant(now())]);
            Admin::query()->whereKey($session->admin_id)->update(['last_seen_at' => Iso::instant(now())]);
        }

        return $session;
    }

    /** On the website and on the older pages at /admin. */
    public static function endAll(string $adminId, ?string $exceptSessionId = null): void
    {
        AdminToken::query()->where('admin_id', $adminId)->when($exceptSessionId, fn ($q) => $q->whereKeyNot($exceptSessionId))->delete();
        DB::table('sessions')->where('user_id', $adminId)->delete();
    }

    public static function changePassword(AdminToken $session, #[SensitiveParameter] string $current, #[SensitiveParameter] string $new, string $network): void
    {
        $admin = $session->admin;
        $account = SignInLimits::account($admin->email);
        // The same limits as for signing in: someone at an unlocked computer could try to guess it here.
        $wait = SignInLimits::take($account, $network, true);
        if ($wait !== null) {
            throw new ServiceError('too_many_attempts', ['retryAfter' => $wait]);
        }
        if (! Passwords::matches($current, $admin->password)) {
            throw new ServiceError('credentials_wrong');
        }
        $hash = Passwords::hash($new);
        DB::transaction(function () use ($admin, $session, $hash): void {
            $changed = Admin::query()->whereKey($admin->id)->whereNull('deactivated_at')->where('password', $admin->password)->toBase()
                ->update(['password' => $hash, 'updated_at' => Iso::instant(now())]);
            if ($changed === 0) {
                throw new ServiceError('credentials_wrong');
            }
            self::endAll($admin->id, $session->id);
        });
        SignInLimits::succeeded($account, $network);
    }

    /** For someone who forgot it, with the command on the server. Ends every session, also those of whoever knew the old one. */
    public static function resetPassword(Admin $admin, #[SensitiveParameter] string $new): void
    {
        DB::transaction(function () use ($admin, $new): void {
            $admin->update(['password' => $new]);
            self::endAll($admin->id);
        });
        SignInLimits::forget(SignInLimits::account($admin->email));
    }

    /** Sessions that are over. */
    public static function erase(): void
    {
        AdminToken::query()->where(fn ($q) => $q->where('expires_at', '<=', Iso::instant(now()))->orWhere('last_used_at', '<=', self::idleSince()))->delete();
    }

    private static function knownKey(string $account, string $network): string
    {
        return "admin-network:{$account}:{$network}";
    }

    /** Fast is fine here: the token is long and random, so nobody can try them all. */
    private static function hash(#[SensitiveParameter] string $token): string
    {
        return hash('sha256', $token);
    }

    private static function idleSince(): string
    {
        return Iso::instant(now()->subHours(config('fanvoy.admin.idle_hours')));
    }
}
