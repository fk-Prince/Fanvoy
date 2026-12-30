<?php

declare(strict_types=1);

namespace App\Domain\Matching;

/** Where PHP and JavaScript differ, the app's way counts: phone and server must agree on every score. */
final class Js
{
    /** What `\s` and `trim()` mean in JavaScript. */
    private const string SPACE = '[\x{9}-\x{D}\x{20}\x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]';

    /** `Math.round`. PHP's own round() first nudges numbers such as 0.49999999999999994 up. */
    public static function round(float $value): float
    {
        $whole = floor($value);

        return $value - $whole >= 0.5 ? $whole + 1 : $whole;
    }

    /** One space between words and none around them. */
    public static function squish(string $text): string
    {
        return trim(self::replaceSpaces($text, ' '), ' ');
    }

    public static function withoutSpaces(string $text): string
    {
        return self::replaceSpaces($text, '');
    }

    private static function replaceSpaces(string $text, string $by): string
    {
        return preg_replace('/'.self::SPACE.'+/u', $by, $text) ?? $text;
    }
}
