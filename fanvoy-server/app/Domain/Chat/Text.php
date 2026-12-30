<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use App\Support\ServiceError;
use SensitiveParameter;

/** What people type, cleaned and measured the way the app does it. */
final class Text
{
    /** Without control characters except new lines, and trimmed like `String.trim()`. Throws `invalid` outside the limits. */
    public static function clean(#[SensitiveParameter] mixed $text, int $minimum, int $maximum): string
    {
        if (! is_string($text)) {
            throw new ServiceError('invalid');
        }
        $plain = preg_replace('/[^\P{Cc}\n]+/u', '', $text);
        $trimmed = $plain === null ? null : preg_replace('/^[\s\p{Z}\x{FEFF}]+|[\s\p{Z}\x{FEFF}]+$/Du', '', $plain);
        if ($trimmed === null) {
            throw new ServiceError('invalid');
        }
        $length = self::length($trimmed);
        if ($length < $minimum || $length > $maximum) {
            throw new ServiceError('invalid');
        }

        return $trimmed;
    }

    /** JavaScript counts UTF-16 units: most emoji are two. */
    private static function length(#[SensitiveParameter] string $text): int
    {
        return intdiv(strlen(mb_convert_encoding($text, 'UTF-16LE', 'UTF-8')), 2);
    }
}
