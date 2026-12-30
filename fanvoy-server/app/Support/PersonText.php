<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Support\Str;

/** Text that a person typed and that others may read. */
final class PersonText
{
    /**
     * Without control characters, which PostgreSQL refuses or which turn the text around it (bidirectional overrides),
     * and trimmed. Null when it is not text or longer than allowed.
     */
    public static function clean(mixed $value, int $maximum): ?string
    {
        if (! is_string($value) || ! mb_check_encoding($value, 'UTF-8')) {
            return null;
        }
        $text = preg_replace('/[\t\r\n\x{2028}\x{2029}]+/u', ' ', $value) ?? '';
        $text = Str::trim(preg_replace('/[\p{Cc}\x{202A}-\x{202E}\x{2066}-\x{2069}]/u', '', $text) ?? '');

        return mb_strlen($text) > $maximum ? null : $text;
    }

    /** The same, and it must show something. */
    public static function required(mixed $value, int $maximum): ?string
    {
        $text = self::clean($value, $maximum);

        return $text === null || preg_match('/[^\p{Z}\p{Cf}\p{M}\x{115F}\x{1160}\x{2800}\x{3164}\x{FFA0}]/u', $text) !== 1 ? null : $text;
    }
}
