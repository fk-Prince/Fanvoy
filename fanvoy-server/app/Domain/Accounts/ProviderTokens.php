<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Support\ServiceError;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use SensitiveParameter;
use Throwable;

/** Checks the ID token that Google or Apple gave to the app. */
final class ProviderTokens
{
    private const array PROVIDERS = [
        'google' => ['keys' => 'https://www.googleapis.com/oauth2/v3/certs', 'issuers' => ['https://accounts.google.com', 'accounts.google.com']],
        'apple' => ['keys' => 'https://appleid.apple.com/auth/keys', 'issuers' => ['https://appleid.apple.com']],
    ];

    private const array HOSTS = ['google' => ['gmail.com'], 'apple' => ['icloud.com', 'me.com', 'mac.com', 'privaterelay.appleid.com']];

    /** Allowed difference between our clock and theirs, in seconds. */
    private const int CLOCK_DIFFERENCE = 60;

    /**
     * @param  'google'|'apple'  $provider
     * @return array{subject: string, verifiedEmail: ?string, isSure: bool} `isSure`: the address is theirs today
     */
    public function check(string $provider, #[SensitiveParameter] string $idToken): array
    {
        $jwt = Jwt::read($idToken);
        $key = $jwt === null ? null : $this->key($provider, $jwt->keyId);
        if ($jwt === null || $key === null || ! $jwt->isSignedBy($key) || ! $this->isForUs($provider, $jwt->claims)) {
            throw new ServiceError('invalid');
        }
        $claims = $jwt->claims;
        $email = $claims['email'] ?? null;
        // Apple has sent this as text and as a boolean.
        $isVerified = in_array($claims['email_verified'] ?? false, [true, 'true'], true);

        $verified = $isVerified && is_string($email) && filter_var($email, FILTER_VALIDATE_EMAIL) !== false ? EmailCodes::normalize($email) : null;

        return ['subject' => $claims['sub'], 'verifiedEmail' => $verified, 'isSure' => $verified !== null && self::vouches($provider, $claims, $verified)];
    }

    /**
     * Each only answers for addresses it hosts. It checked any other once, when that account was made there, and the
     * address may belong to someone else by now. See developers.google.com/identity/sign-in/web/backend-auth.
     *
     * @param  array<string, mixed>  $claims
     */
    private static function vouches(string $provider, array $claims, string $email): bool
    {
        return in_array(Str::afterLast($email, '@'), self::HOSTS[$provider], true)
            || ($provider === 'google' && is_string($claims['hd'] ?? null) && $claims['hd'] !== '');
    }

    /** @param array<string, mixed> $claims */
    private function isForUs(string $provider, array $claims): bool
    {
        $now = now()->getTimestamp();
        $subject = $claims['sub'] ?? null;
        $expires = $claims['exp'] ?? null;
        $issued = $claims['iat'] ?? null;

        return in_array($claims['iss'] ?? null, self::PROVIDERS[$provider]['issuers'], true)
            && in_array($claims['aud'] ?? null, config("fanvoy.sign_in.{$provider}_client_ids"), true)
            && is_string($subject) && $subject !== '' && strlen($subject) <= 255
            && is_numeric($expires) && $expires > $now - self::CLOCK_DIFFERENCE
            && is_numeric($issued) && $issued <= $now + self::CLOCK_DIFFERENCE;
    }

    /** @return ?array<string, mixed> */
    private function key(string $provider, string $keyId): ?array
    {
        $name = "sign-in-keys:{$provider}";
        $find = fn (?array $keys): ?array => collect($keys)->first(fn (mixed $k): bool => is_array($k) && ($k['kid'] ?? null) === $keyId);
        $found = $find(Cache::get($name));
        // Providers change keys without notice, so an unknown one is worth asking again, but made-up ones must not make us ask all the time.
        if ($found !== null || ! Cache::add("{$name}:asked", true, 60)) {
            return $found;
        }
        try {
            $keys = Http::timeout(5)->connectTimeout(3)->withoutRedirecting()->acceptJson()->get(self::PROVIDERS[$provider]['keys'])->throw()->json('keys');
        } catch (Throwable $error) {
            Cache::forget("{$name}:asked");
            Log::error('The sign-in keys could not be loaded.', ['provider' => $provider, 'error' => $error::class]);
            throw new ServiceError('unknown');
        }
        if (is_array($keys)) {
            Cache::put($name, $keys, now()->addHours(6));
        }

        return $find(is_array($keys) ? $keys : null);
    }
}
