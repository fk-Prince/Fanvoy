<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Support\ServiceError;

final class SignInMethods
{
    public const array ALL = ['password', 'google', 'apple'];

    /** @return array<'password'|'google'|'apple'> */
    public static function available(): array
    {
        return array_values(array_filter(self::ALL, self::isAvailable(...)));
    }

    /** Also refuses `email`, the emailed code on its own, which older apps still ask for. */
    public static function require(string $method): void
    {
        if (! self::isAvailable($method)) {
            throw new ServiceError('method_unavailable');
        }
    }

    /** Codes for signing up and for a new password. The log mailer writes them to a file. That is for development only. */
    public static function requireCodes(): void
    {
        if (app()->isProduction() && in_array(config('mail.default'), ['log', 'array'], true)) {
            throw new ServiceError('method_unavailable');
        }
    }

    private static function isAvailable(string $method): bool
    {
        return match ($method) {
            'password' => true,
            'google', 'apple' => config("fanvoy.sign_in.{$method}_client_ids") !== [],
            default => false,
        };
    }
}
