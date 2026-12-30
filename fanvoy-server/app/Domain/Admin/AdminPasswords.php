<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Accounts\Passwords;
use App\Support\ServiceError;
use SensitiveParameter;

/** Longer than those of the app: a moderator sees more. */
final class AdminPasswords
{
    public const int SHORTEST = 12;

    /** In bytes. Bcrypt ignores everything after these. */
    public const int LONGEST = 72;

    /** @return ?string what is wrong with it, as a code for `fields`, or null */
    public static function problem(#[SensitiveParameter] mixed $password, #[SensitiveParameter] string $email): ?string
    {
        if (! is_string($password) || $password === '') {
            return 'required';
        }
        if (strlen($password) < self::SHORTEST) {
            return 'too_short';
        }
        if (strlen($password) > self::LONGEST) {
            return 'too_long';
        }
        if (str_contains($password, "\0")) {
            return 'not_valid';
        }
        try {
            Passwords::requireGood($password, $email);
        } catch (ServiceError) {
            return 'too_common';
        }

        return null;
    }
}
