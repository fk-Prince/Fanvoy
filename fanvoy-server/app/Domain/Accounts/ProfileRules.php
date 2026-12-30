<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Domain\Groups\GroupName;
use App\Support\PersonText;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** `profileInputSchema` of the app, without `photoUri`. */
final class ProfileRules
{
    /** ISO 3166-1 alpha-2. The same list as `features/onboarding/codes.ts` in the app. */
    private const string COUNTRIES = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ '
        .'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR '
        .'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP '
        .'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ '
        .'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW '
        .'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ '
        .'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW';

    private const int BIO = 200;

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     *
     * @throws ValidationException
     */
    public static function check(array $input): array
    {
        $name = PersonText::required($input['displayName'] ?? null, 60);
        $input = [
            ...$input,
            // Strangers read it, like the name of a group.
            'displayName' => $name === null || GroupName::leadsElsewhere($name) ? null : $name,
            'homeCity' => PersonText::required($input['homeCity'] ?? null, 80),
        ];
        // The only text with several lines. Laravel turns empty text into null.
        if (array_key_exists('bio', $input) && ($input['bio'] === null || is_string($input['bio']))) {
            $lines = explode("\n", str_replace(["\r\n", "\r"], "\n", (string) $input['bio']));
            $clean = array_map(fn (string $line): ?string => PersonText::clean($line, self::BIO), $lines);
            $input['bio'] = in_array(null, $clean, true) ? null : trim(implode("\n", $clean));
        }

        return Validator::make($input, [
            'displayName' => ['required'],
            'birthDate' => ['required', 'string', 'date_format:Y-m-d', 'after_or_equal:1900-01-01'],
            'homeCity' => ['required'],
            'homeCountry' => ['present', 'nullable', 'string', Rule::in(explode(' ', self::COUNTRIES))],
            'languages' => ['present', 'list', 'max:100'],
            'languages.*' => ['required', 'string', 'max:20', 'regex:/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/D'],
            'bio' => ['present', 'string', 'max:'.self::BIO],
            'style' => ['present', 'nullable', 'string', Rule::in(['front', 'crowd', 'seated', 'back'])],
            'favoriteArtistIds' => ['present', 'list', 'max:200'],
            'favoriteArtistIds.*' => ['required', 'string', 'uuid'],
            'gender' => ['present', 'nullable', 'string', Rule::in(['woman', 'man', 'nonbinary'])],
        ])->validate();
    }

    /** Full years between two `YYYY-MM-DD` dates. A 29 February birthday counts from 1 March. */
    public static function ageOn(string $birthDate, string $today): int
    {
        $years = (int) substr($today, 0, 4) - (int) substr($birthDate, 0, 4);

        return substr($today, 5) >= substr($birthDate, 5) ? $years : $years - 1;
    }
}
