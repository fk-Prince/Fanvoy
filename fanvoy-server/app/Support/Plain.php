<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Support\Str;
use Normalizer;

final class Plain
{
    /** Letters that Unicode does not split into a base letter and an accent. Same list as `domain/text.ts` in the app. */
    private const array LETTERS = ['ø' => 'o', 'ł' => 'l', 'đ' => 'd', 'ð' => 'd', 'þ' => 'th', 'ı' => 'i', 'ß' => 'ss', 'æ' => 'ae', 'œ' => 'oe'];

    /** Characters that show nothing. Left in, they would make two names differ that nobody can tell apart. */
    private const string UNSEEN = '\p{Cf}\x{034F}\x{115F}\x{1160}\x{17B4}\x{17B5}\x{180B}-\x{180F}\x{2800}\x{3164}\x{FE00}-\x{FE0F}\x{FFA0}\x{E0000}-\x{E0FFF}';

    /** Lower case without accents and unseen characters, so "malmo" finds "Malmö". */
    public static function text(string $text): string
    {
        return strtr(mb_strtolower(self::unaccented($text)), self::LETTERS);
    }

    /** The same, with capitals as they were typed. */
    public static function unaccented(string $text): string
    {
        $split = Normalizer::normalize($text, Normalizer::FORM_KD);

        return preg_replace('/[\x{0300}-\x{036f}'.self::UNSEEN.']/u', '', $split === false ? $text : $split) ?? $text;
    }

    public static function same(string $a, string $b): bool
    {
        return Str::squish(self::text($a)) === Str::squish(self::text($b));
    }
}
