<?php

declare(strict_types=1);

namespace App\Domain\Matching;

/** Fixed exchange rates, the same table as `domain/money.ts` in the app: change both. Only good for comparing budgets. */
final class Estimate
{
    private const array DIGITS = ['JPY' => 0, 'KRW' => 0, 'KWD' => 3];

    /** Units of the currency for one US dollar, as of 2026-12-01. */
    private const array PER_USD = [
        'USD' => 1, 'EUR' => 0.9, 'GBP' => 0.78, 'JPY' => 150, 'KRW' => 1400, 'PHP' => 58, 'AUD' => 1.5, 'BRL' => 5.5,
        'CAD' => 1.38, 'MXN' => 18.5, 'SGD' => 1.32, 'INR' => 87, 'KWD' => 0.307, 'ZAR' => 18, 'EGP' => 49,
    ];

    /** Minor units in the other currency. Null when there is no rate for either one. */
    public static function convert(int $minor, string $from, string $to): ?float
    {
        if ($from === $to) {
            return (float) $minor;
        }
        $source = self::PER_USD[$from] ?? null;
        $target = self::PER_USD[$to] ?? null;
        if ($source === null || $target === null) {
            return null;
        }
        $major = (float) $minor / 10 ** self::digits($from);

        return Js::round(($major / $source) * $target * 10 ** self::digits($to));
    }

    private static function digits(string $currency): int
    {
        return self::DIGITS[$currency] ?? 2;
    }
}
