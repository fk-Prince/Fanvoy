<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use App\Support\ServiceError;
use Illuminate\Support\Carbon;
use SensitiveParameter;

/** `meetingPointInputSchema` of the app. */
final class MeetingPointInput
{
    /**
     * @param  array<mixed>  $input
     * @return array{place: string, at: Carbon, note: string, latitude: ?float, longitude: ?float}
     */
    public static function parse(#[SensitiveParameter] array $input): array
    {
        if (! array_key_exists('note', $input)) {
            throw new ServiceError('invalid');
        }

        return [
            'place' => Text::clean($input['place'] ?? null, 1, 120),
            'at' => self::instant($input['at'] ?? null),
            // Laravel turns an empty string into null.
            'note' => Text::clean($input['note'] ?? '', 0, 200),
            ...self::pin($input['pin'] ?? null),
        ];
    }

    /** UTC with a Z, seconds and their fraction optional, like `z.iso.datetime()`. */
    private static function instant(mixed $at): Carbon
    {
        if (! is_string($at) || preg_match('/^(\d{4})-(\d\d)-(\d\d)T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?Z$/D', $at, $part) !== 1
            || ! checkdate((int) $part[2], (int) $part[3], (int) $part[1])) {
            throw new ServiceError('invalid');
        }

        // PHP reads at most six digits of a fraction.
        return Carbon::parse(preg_replace('/(\.\d{6})\d+/', '$1', $at));
    }

    /** @return array{latitude: ?float, longitude: ?float} */
    private static function pin(#[SensitiveParameter] mixed $pin): array
    {
        if ($pin === null) {
            return ['latitude' => null, 'longitude' => null];
        }

        return ['latitude' => self::degrees($pin, 'latitude', 90), 'longitude' => self::degrees($pin, 'longitude', 180)];
    }

    private static function degrees(#[SensitiveParameter] mixed $pin, string $name, int $limit): float
    {
        $value = is_array($pin) ? ($pin[$name] ?? null) : null;
        if ((! is_int($value) && ! is_float($value)) || abs($value) > $limit) {
            throw new ServiceError('invalid');
        }

        return (float) $value;
    }
}
