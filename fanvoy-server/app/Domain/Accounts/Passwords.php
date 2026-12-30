<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Support\Attempts;
use App\Support\ServiceError;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use SensitiveParameter;

/** Which passwords are good enough, how they are stored, and how often someone may guess. */
final class Passwords
{
    private const int SHORTEST = 8;

    /** In bytes. Bcrypt ignores everything after these. */
    private const int LONGEST = 72;

    /** Throws `password_weak`. It costs nothing and tells nothing about an account, so call it before a code is used up. */
    public static function requireGood(#[SensitiveParameter] string $password, #[SensitiveParameter] string $email): void
    {
        $email = EmailCodes::normalize($email);
        $plain = mb_strtolower($password);
        if (strlen($password) < self::SHORTEST || ! self::fits($password) || in_array($plain, [$email, Str::beforeLast($email, '@')], true)
            || in_array($plain, file(resource_path('common-passwords.txt'), FILE_IGNORE_NEW_LINES) ?: [], true)) {
            throw new ServiceError('password_weak');
        }
    }

    /** Takes long on purpose. Not while a row is locked. */
    public static function hash(#[SensitiveParameter] string $password): string
    {
        return Hash::make($password);
    }

    /** Without an account, or for one without a password, it does the same work as for a wrong password. */
    public static function matches(#[SensitiveParameter] string $password, #[SensitiveParameter] ?string $hash): bool
    {
        if ($hash === null || ! self::fits($password)) {
            Hash::make('nobody');

            return false;
        }

        return Hash::check($password, $hash);
    }

    /**
     * Counts a try to sign in, before the slow part. Give the limits back with {@see Attempts::giveBack()} when the password
     * was right, so that only wrong ones count.
     *
     * @return array<string, array{string, int, int}>
     */
    public static function countSignIn(#[SensitiveParameter] string $email, string $network, string $wideNetwork): array
    {
        $address = EmailCodes::limitHash($email);
        $most = config('fanvoy.sign_in.wrong_passwords');
        $limits = [
            'block' => ["password-block:{$wideNetwork}", $most['per_minute_per_block'], 60],
            'network' => ["password-network:{$network}", $most['per_minute_per_network'], 60],
            'minute' => ["password-minute:{$address}:{$network}", $most['per_minute'], 60],
            'known' => ["password-known:{$address}:{$wideNetwork}", PHP_INT_MAX, 600],
            'address' => ["password-address:{$address}", $most['per_ten_minutes_everywhere'], 600],
        ];
        Attempts::take($limits, $most['per_ten_minutes_at_most']);

        return $limits;
    }

    /**
     * The same for the current password, which someone who holds an unlocked phone could try to guess.
     *
     * @return array<string, array{string, int, int}>
     */
    public static function countChange(string $userId): array
    {
        $limits = ['minute' => ["password-change:{$userId}", 5, 60], 'hour' => ["password-change-hour:{$userId}", 20, 3600]];
        Attempts::take($limits);

        return $limits;
    }

    /** Bcrypt would stop at a zero byte and take only the beginning of a longer one. */
    private static function fits(#[SensitiveParameter] string $password): bool
    {
        return strlen($password) <= self::LONGEST && ! str_contains($password, "\0");
    }
}
