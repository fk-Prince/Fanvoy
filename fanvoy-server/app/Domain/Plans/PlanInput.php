<?php

declare(strict_types=1);

namespace App\Domain\Plans;

use App\Support\PersonText;
use App\Support\ServiceError;
use ResourceBundle;

/** Checks what a person sent as their plan, like `planInputSchema` in the app, and turns it into columns. */
final class PlanInput
{
    private const int SAFE_INTEGER = 9_007_199_254_740_991;

    /**
     * @param  array<mixed>  $input
     * @return array<string, mixed>
     */
    public static function columns(array $input): array
    {
        $section = self::present($input, 'ticketSection');
        $country = self::present($input, 'originCountry');
        $budget = self::present($input, 'budget');
        $room = self::present($input, 'room');
        $needs = self::needs($input['needs'] ?? null);
        self::check(in_array('room', $needs, true) === ($room !== null));
        [$minimum, $maximum] = self::ages($input['ageRange'] ?? null);
        $arrival = self::date($input['arrivalDate'] ?? null);
        $departure = self::date($input['departureDate'] ?? null);
        self::check($departure >= $arrival);

        return [
            'ticket_status' => self::oneOf($input['ticketStatus'] ?? null, ['have', 'buying', 'unsure']),
            'ticket_section' => $section === null ? null : (self::text(PersonText::clean($section, 40)) ?: null),
            'origin_city' => self::text(PersonText::required($input['originCity'] ?? null, 80)),
            'origin_country' => $country === null ? null : self::code($country, 2),
            'arrival_date' => $arrival,
            'departure_date' => $departure,
            ...self::budget($budget),
            'needs' => $needs,
            'room_type' => $room === null ? null : self::oneOf(self::part($room, 'type'), ['own_room', 'own_bed', 'shared_bed']),
            'room_gender' => $room === null ? null : self::oneOf(self::part($room, 'gender'), ['same_only', 'any']),
            'age_min' => $minimum,
            'age_max' => $maximum,
        ];
    }

    /** @phpstan-assert true $ok */
    private static function check(bool $ok): void
    {
        if (! $ok) {
            throw new ServiceError('invalid');
        }
    }

    /**
     * May be null, but not left out: an older app must not erase a field it does not know.
     *
     * @param  array<mixed>  $input
     */
    private static function present(array $input, string $name): mixed
    {
        self::check(array_key_exists($name, $input));

        return $input[$name];
    }

    private static function part(mixed $value, string $name): mixed
    {
        self::check(is_array($value));

        return $value[$name] ?? null;
    }

    private static function text(?string $text): string
    {
        return $text ?? throw new ServiceError('invalid');
    }

    /** @param  array<string>  $allowed */
    private static function oneOf(mixed $value, array $allowed): string
    {
        self::check(in_array($value, $allowed, true));

        return $value;
    }

    /** @return array<string> */
    private static function needs(mixed $value): array
    {
        self::check(is_array($value) && array_is_list($value) && $value !== [] && count($value) <= 20);

        return array_values(array_unique(array_map(fn (mixed $v): string => self::oneOf($v, ['company', 'ride', 'room']), $value)));
    }

    /** @return array{int, int} */
    private static function ages(mixed $value): array
    {
        $minimum = self::part($value, 'min');
        $maximum = self::part($value, 'max');
        ['steps' => $steps, 'oldest' => $oldest, 'minimum_ages' => $ages] = config('fanvoy.age_limits');
        self::check(in_array($minimum, $steps, true) && is_int($maximum) && ($maximum === $oldest || in_array($maximum + 1, $steps, true))
            && $maximum - $minimum + 1 >= $ages);

        return [$minimum, $maximum];
    }

    /** A day that exists, as `YYYY-MM-DD`. */
    private static function date(mixed $value): string
    {
        self::check(is_string($value) && preg_match('/^([1-9]\d{3})-(\d\d)-(\d\d)$/D', $value, $m) === 1
            && checkdate((int) $m[2], (int) $m[3], (int) $m[1]));

        return $value;
    }

    /** @return array{budget_minor: ?int, budget_currency: ?string} */
    private static function budget(mixed $value): array
    {
        if ($value === null) {
            return ['budget_minor' => null, 'budget_currency' => null];
        }
        $minor = self::part($value, 'minor');
        $currency = self::code(self::part($value, 'currency'), 3);
        self::check(is_int($minor) && $minor >= 0 && $minor <= self::SAFE_INTEGER);
        self::check(ResourceBundle::create('en', 'ICUDATA-curr')?->get('Currencies')?->get($currency) !== null);

        return ['budget_minor' => $minor, 'budget_currency' => $currency];
    }

    private static function code(mixed $value, int $length): string
    {
        self::check(is_string($value) && preg_match('/^[A-Z]{'.$length.'}$/D', $value) === 1);

        return $value;
    }
}
