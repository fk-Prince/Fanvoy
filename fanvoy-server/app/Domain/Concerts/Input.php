<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

/** Text as the app's checks see it. */
final class Input
{
    /** As `trim()` in JavaScript, which knows more kinds of space than PHP's. */
    public static function trim(string $text): string
    {
        return preg_replace('/^[\s\x{FEFF}]+|[\s\x{FEFF}]+$/uD', '', $text) ?? '';
    }

    /** As `length` in JavaScript: an emoji counts as two. */
    public static function length(string $text): int
    {
        return intdiv(strlen(mb_convert_encoding($text, 'UTF-16LE', 'UTF-8')), 2);
    }

    /**
     * Without characters that show nothing or turn the text around. Joiners stay where they shape what people see:
     * between emoji, and between the letters of Arabic, Persian and Indian scripts. Comparing names ignores them.
     */
    private static function withoutUnseen(string $text): string
    {
        $emoji = '[\x{2190}-\x{2BFF}\x{1F000}-\x{1FAFF}\x{FE0F}]';
        $joined = '[\p{Arabic}\p{Syriac}\p{Devanagari}\p{Bengali}\p{Gurmukhi}\p{Gujarati}\p{Oriya}\p{Tamil}\p{Telugu}\p{Kannada}\p{Malayalam}\p{Sinhala}]';
        $kept = "(?<={$emoji})\\x{200D}(?={$emoji})|(?<={$joined})[\\x{200C}\\x{200D}](?={$joined})";

        return preg_replace("/(?:{$kept})(*SKIP)(*FAIL)|[\\p{Cf}\\x{115F}\\x{1160}\\x{2800}\\x{3164}\\x{FFA0}]/u", '', $text) ?? '';
    }

    /** One trimmed line of 1 to `$maximum` characters with something visible in it, or null. */
    public static function line(mixed $value, int $maximum): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $text = self::trim(self::withoutUnseen($value));

        return self::length($text) <= $maximum && preg_match('/\p{Cc}/u', $text) === 0
            && preg_match('/[^\p{Cc}\p{Cf}\p{Z}\p{M}]/u', $text) === 1 ? $text : null;
    }
}
