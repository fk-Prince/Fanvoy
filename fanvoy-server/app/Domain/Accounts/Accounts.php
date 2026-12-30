<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Models\User;
use App\Support\Attempts;
use App\Support\Changes;
use App\Support\DailyLimit;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Mail\Mailable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Laravel\Sanctum\PersonalAccessToken;
use SensitiveParameter;
use Throwable;

/** Who someone is, and the token their phone carries. */
final class Accounts
{
    private const string METHOD = 'method:';

    private const string ONLY_DELETE = 'only:delete-account';

    public function __construct(private readonly EmailCodes $codes, private readonly ProviderTokens $providers) {}

    /**
     * The code proves the address. An account from Google or Apple has no password yet and gets this one. For one that has a
     * password this is `account_exists`: only after the code, so nobody else learns it.
     */
    public function signUp(
        #[SensitiveParameter] string $email,
        #[SensitiveParameter] string $password,
        #[SensitiveParameter] string $challenge,
        #[SensitiveParameter] string $code,
    ): User {
        Passwords::requireGood($password, $email);
        $this->codes->redeem($email, $challenge, $code);

        $email = EmailCodes::normalize($email);
        $hash = Passwords::hash($password);
        $gotPassword = false;
        $user = DB::transaction(function () use ($email, $hash, &$gotPassword): User {
            // Of two at the same moment, the unique address lets one through. The other then finds that account.
            $user = User::query()->firstOrCreate(['email' => $email], ['password' => $hash]);
            if ($user->wasRecentlyCreated) {
                SuspensionFingerprints::meet($user, ['email' => $email]);
                KeptLimits::restore($user, ['email' => $email]);

                return $user;
            }
            $user = User::query()->lockForUpdate()->find($user->id) ?? throw new ServiceError('unknown');
            if ($user->password !== null) {
                throw new ServiceError('account_exists');
            }
            if ($user->suspended_at === null) {
                $user->update(['password' => $hash]);
                $gotPassword = true;
            }

            return $user;
        });
        if ($gotPassword) {
            self::tellOwner($email, new PasswordChangedMail(now()));
        }

        return self::allowed($user);
    }

    /** An unknown address, an account without a password and a wrong password are the same `credentials_wrong`. */
    public function byPassword(#[SensitiveParameter] string $email, #[SensitiveParameter] string $password, string $network, string $wideNetwork): User
    {
        $counted = Passwords::countSignIn($email, $network, $wideNetwork);
        $user = User::query()->firstWhere('email', EmailCodes::normalize($email));
        if (! Passwords::matches($password, $user?->password)) {
            throw new ServiceError('credentials_wrong');
        }
        Attempts::giveBack($counted);

        return self::allowed($user);
    }

    /** The code proves the address. Signs out every phone, because one of them may be why the password is changed. */
    public function resetPassword(
        #[SensitiveParameter] string $email,
        #[SensitiveParameter] string $password,
        #[SensitiveParameter] string $challenge,
        #[SensitiveParameter] string $code,
    ): User {
        Passwords::requireGood($password, $email);
        $this->codes->redeem($email, $challenge, $code);

        $email = EmailCodes::normalize($email);
        $hash = Passwords::hash($password);
        $user = DB::transaction(function () use ($email, $hash): User {
            $user = User::query()->lockForUpdate()->firstWhere('email', $email) ?? throw new ServiceError('no_account');
            // Nothing changes for someone suspended, who is refused below.
            if ($user->suspended_at === null) {
                $user->update(['password' => $hash]);
                $this->signOutEverywhere($user, false, null);
            }

            return $user;
        });
        $user = self::allowed($user);
        self::tellOwner($email, new PasswordChangedMail(now()));

        return $user;
    }

    /** This phone stays signed in, and keeps its push token if it says which that is. Every other one is signed out. */
    public function changePassword(User $user, #[SensitiveParameter] ?string $current, #[SensitiveParameter] string $new, ?string $pushToken): void
    {
        // Without a verified address there is nothing to sign in with next to the password.
        $email = $user->email ?? throw new ServiceError('method_unavailable');
        Passwords::requireGood($new, $email);
        $before = $user->password;
        if ($before !== null) {
            if ($current === null) {
                throw new ServiceError('invalid');
            }
            $counted = Passwords::countChange($user->id);
            if (! Passwords::matches($current, $before)) {
                throw new ServiceError('credentials_wrong');
            }
            Attempts::giveBack($counted);
        }
        $hash = Passwords::hash($new);
        DB::transaction(function () use ($user, $before, $hash, $pushToken): void {
            DailyLimit::takeTurns($user->id);
            // Another phone may have changed the password or signed this one out while this one was being checked.
            if ($user->tokens()->whereKey($user->currentAccessToken()->id)->doesntExist()) {
                throw new ServiceError('not_signed_in');
            }
            if (self::passwordOf($user->id) !== $before) {
                throw new ServiceError('credentials_wrong');
            }
            $user->update(['password' => $hash]);
            $this->signOutEverywhere($user, true, $pushToken);
        });
        self::tellOwner($email, new PasswordChangedMail(now()));
    }

    /**
     * Throws `email_code_required` when the provider cannot vouch for the address. The same call then works with the
     * challenge and code of an email to that address. It is asked for whether or not there is an account.
     *
     * @param  'google'|'apple'  $provider
     */
    public function byProvider(
        string $provider,
        #[SensitiveParameter] string $idToken,
        #[SensitiveParameter] ?string $challenge = null,
        #[SensitiveParameter] ?string $code = null,
    ): User {
        ['subject' => $subject, 'verifiedEmail' => $email, 'isSure' => $isSure] = $this->providers->check($provider, $idToken);
        $column = "{$provider}_id";
        if ($email !== null && ! $isSure && User::query()->where($column, $subject)->doesntExist()) {
            if ($challenge === null || $code === null) {
                throw new ServiceError('email_code_required');
            }
            $this->codes->redeem($email, $challenge, $code);
        }

        return self::allowed(DB::transaction(function () use ($provider, $column, $subject, $email): User {
            $known = User::query()->firstWhere($column, $subject);
            if ($known !== null) {
                return $known;
            }
            $sameEmail = $email === null ? null : User::query()->where('email', $email)->lockForUpdate()->first();
            if ($sameEmail !== null && $sameEmail->getAttribute($column) === null) {
                $sameEmail->update([$column => $subject]);
                $user = $sameEmail;
            } else {
                // An address that is unverified, or that belongs to an account linked to someone else there, is not stored.
                $user = User::query()->createOrFirst([$column => $subject], ['email' => $sameEmail === null ? $email : null]);
            }
            SuspensionFingerprints::meet($user, [$provider => $subject, 'email' => $email]);
            KeptLimits::restore($user, [$provider => $subject, 'email' => $email]);

            return $user;
        }, 3));
    }

    public function issueToken(User $user, string $method, ?string $deviceName): string
    {
        $name = Str::limit(Str::squish(preg_replace('/\p{C}+/u', ' ', (string) $deviceName) ?? ''), 60, '') ?: 'Phone';
        $token = DB::transaction(function () use ($user, $method, $name): string {
            DailyLimit::takeTurns($user->id);
            // The password was changed since it was checked. That signed everyone out, and this would be one more.
            if ($method === 'password' && self::passwordOf($user->id) !== $user->password) {
                throw new ServiceError('credentials_wrong');
            }

            return $user->createToken($name, [self::METHOD.$method], now()->addDays(config('fanvoy.sign_in.token_days')))->plainTextToken;
        });
        // Not for the sign-in that made the account.
        if ($user->email !== null && ! $user->wasRecentlyCreated) {
            self::tellOwner($user->email, new NewSignInMail($name, now()));
        }

        return $token;
    }

    /** @return array<int, array{id: string, name: string, createdAt: string, lastUsedAt: ?string, isCurrent: bool}> newest first */
    public function sessions(User $user): array
    {
        return $user->tokens()->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', Iso::instant(now())))->orderByDesc('id')->get()
            ->reject(self::onlyDeletes(...))
            ->map(fn (PersonalAccessToken $t): array => [
                'id' => (string) $t->id, 'name' => $t->name, 'createdAt' => Iso::instant($t->created_at),
                'lastUsedAt' => $t->last_used_at === null ? null : Iso::instant($t->last_used_at),
                'isCurrent' => $t->is($user->currentAccessToken()),
            ])->values()->all();
    }

    /** On every phone. With `$keepCurrent` this one stays signed in, and keeps its push token if it says which that is. */
    public function signOutEverywhere(User $user, bool $keepCurrent, ?string $pushToken): void
    {
        DB::transaction(function () use ($user, $keepCurrent, $pushToken): void {
            $user->tokens()->when($keepCurrent, fn ($q) => $q->whereKeyNot($user->currentAccessToken()->id))->delete();
            $user->pushTokens()->when($keepCurrent && $pushToken !== null, fn ($q) => $q->where('token', '<>', $pushToken))->delete();
            // Phones that are open ask again, and find out that they are signed out.
            Changes::notify([$user->id], ['profile']);
        });
    }

    /** @return array{userId: string, method: string, hasProfile: bool} */
    public function session(User $user, string $method): array
    {
        return ['userId' => $user->id, 'method' => $method, 'hasProfile' => $user->hasProfile()];
    }

    /** The token remembers how its owner signed in. */
    public function methodOf(User $user): string
    {
        $token = $user->currentAccessToken();
        $abilities = $token instanceof PersonalAccessToken ? (array) $token->abilities : [];
        $method = Str::after((string) collect($abilities)->first(fn (string $a): bool => str_starts_with($a, self::METHOD)), self::METHOD);

        // Phones that signed in with an emailed code, before there were passwords, stay signed in.
        return in_array($method, SignInMethods::ALL, true) ? $method : 'password';
    }

    /** Only this phone: other phones stay signed in, and a push token of someone else is not touched. */
    public function signOut(User $user, ?string $pushToken): void
    {
        DB::transaction(function () use ($user, $pushToken): void {
            if ($pushToken !== null) {
                $user->pushTokens()->where('token', $pushToken)->delete();
            }
            $user->currentAccessToken()->delete();
        });
    }

    /** A token that a suspended person gets while `fanvoy.account_deletion` is on. AppServiceProvider refuses it everywhere but at the deletion. */
    public static function onlyDeletes(mixed $token): bool
    {
        return $token instanceof PersonalAccessToken && $token->abilities === [self::ONLY_DELETE];
    }

    /** Asked again, because the model still has what it was loaded with. */
    private static function passwordOf(string $userId): ?string
    {
        return User::query()->toBase()->where('id', $userId)->value('password');
    }

    /** What it tells about has happened already, so a mail server that fails must not undo that. */
    private static function tellOwner(#[SensitiveParameter] string $email, Mailable $mail): void
    {
        try {
            Mail::to($email)->send($mail);
        } catch (Throwable $error) {
            Log::error('An email about a sign-in or a new password could not be sent.', ['mail' => $mail::class, 'error' => $error::class]);
        }
    }

    /** Whoever comes here has just proved who they are. Someone suspended is refused, but can still delete the account if people can do that at all. */
    private static function allowed(User $user): User
    {
        // A new row does not know its other columns yet. The others keep the password that was checked, see issueToken().
        if ($user->wasRecentlyCreated) {
            $user->refresh();
        }
        if ($user->suspended_at !== null) {
            $user->tokens()->delete();
            if (! config('fanvoy.account_deletion')) {
                throw new ServiceError('account_suspended');
            }
            $expires = now()->addMinutes(config('fanvoy.sign_in.deletion_minutes'));
            throw new ServiceError('account_suspended', [
                'deletionToken' => $user->createToken('Deletion only', [self::ONLY_DELETE], $expires)->plainTextToken,
            ]);
        }

        return $user;
    }
}
