<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

use App\Support\Plain;
use Spoofchecker;

/** Text made to look like other text, by the Unicode rules that browsers use too. */
final class LookAlike
{
    /** Cyrillic letters that can be read as Latin ones. The same idea and nearly the same list as in Chrome. */
    private const string LATIN_IN_CYRILLIC = 'асԁеԍһіјӏорԗԛѕԝхуъьҽпгѵѡ';

    /** Whether people could take one name for the other. Spaces and signs do not count, "Rеal-Act" is "Real Act". */
    public static function same(string $a, string $b): bool
    {
        $checker = new Spoofchecker;
        foreach (self::spellings($a) as $one) {
            foreach (self::spellings($b) as $other) {
                if ($one === $other || $checker->areConfusable($one, $other)) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Some letters look alike only as capitals, others only as small ones, and a capital I in "ReaI" only as it was typed.
     *
     * @return list<string>
     */
    private static function spellings(string $name): array
    {
        $typed = self::letters(Plain::unaccented($name));
        $small = Plain::text($typed);

        return array_values(array_unique([$typed, $small, mb_strtoupper($small), Plain::text(str_replace('I', 'l', $typed))]));
    }

    /**
     * Whether one part of a host name passes for another one: it mixes alphabets that no language writes together
     * (Japanese, Korean and Chinese with Latin letters are fine), or is Cyrillic with only Latin-looking letters.
     */
    public static function isDeceptive(string $label, bool $endingIsLatin): bool
    {
        if (preg_match('/^[\x00-\x7f]*$/D', $label) === 1) {
            return false;
        }
        $checker = new Spoofchecker;
        $checker->setChecks(Spoofchecker::SINGLE_SCRIPT | Spoofchecker::INVISIBLE);
        $checker->setRestrictionLevel(Spoofchecker::HIGHLY_RESTRICTIVE);

        return $checker->isSuspicious($label)
            || ($endingIsLatin && preg_match('/^['.self::LATIN_IN_CYRILLIC.'0-9-]+$/uD', $label) === 1);
    }

    private static function letters(string $text): string
    {
        $letters = preg_replace('/[^\p{L}\p{M}\p{N}]+/u', '', $text) ?? '';

        return $letters === '' ? $text : $letters;
    }
}
