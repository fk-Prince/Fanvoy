<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Admin\Overview;
use App\Support\PersonText;
use App\Support\ServiceError;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/** Reads what the website sends. Everything wrong is `invalid`, with a code for each field. */
final class Input
{
    private const int LONGEST_SEARCH = 80;

    private const int SHORTEST_NOTE = 3;

    private const int LONGEST_NOTE = 500;

    /** More pages than any list has. A larger number would not fit the database. */
    private const int LAST_PAGE = 1_000_000;

    /** @param array<string, ?string> $problems by field, null where nothing is wrong */
    public static function refuse(array $problems): void
    {
        $problems = array_filter($problems, fn (?string $problem): bool => $problem !== null);
        if ($problems !== []) {
            throw new ServiceError('invalid', ['fields' => $problems]);
        }
    }

    /** Checks it. The paginator then reads it by itself. */
    public static function page(Request $request, string $name = 'page'): void
    {
        $page = $request->query($name);
        $isGood = $page === null || (is_string($page) && preg_match('/^[1-9]\d{0,6}$/D', $page) === 1 && (int) $page <= self::LAST_PAGE);
        self::refuse([$name => $isGood ? null : 'not_valid']);
    }

    /** @param list<string> $choices the first one counts when nothing is sent */
    public static function choice(Request $request, string $name, array $choices): string
    {
        $value = $request->query($name) ?? $choices[0];
        self::refuse([$name => in_array($value, $choices, true) ? null : 'not_valid']);

        return $value;
    }

    public static function search(Request $request): string
    {
        $text = $request->query('q') ?? '';
        if (! is_string($text) || ! mb_check_encoding($text, 'UTF-8') || str_contains($text, "\0")) {
            self::refuse(['q' => 'not_valid']);
        }
        $text = Str::trim($text);
        self::refuse(['q' => mb_strlen($text) > self::LONGEST_SEARCH ? 'too_long' : null]);

        return $text;
    }

    /** The reason of a decision. */
    public static function note(Request $request): string
    {
        self::refuse(['note' => self::noteProblem($request)]);

        return self::text($request, 'note');
    }

    /** For invitations, where the reason may be left out. */
    public static function optionalNote(Request $request): string
    {
        return self::text($request, 'note') === '' && ! is_array($request->input('note')) ? '' : self::note($request);
    }

    /** What the moderator had in front of them, as the server sent it. */
    public static function seenAt(Request $request): Carbon
    {
        $sent = self::text($request, 'seenAt');
        self::refuse(['seenAt' => match (true) {
            $sent === '' => 'required',
            preg_match('/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/D', $sent) !== 1 => 'not_valid',
            default => null,
        }]);

        return Carbon::parse($sent)->min(now());
    }

    public static function email(Request $request): string
    {
        $email = Str::lower(Str::trim(self::text($request, 'email')));
        self::refuse(['email' => match (true) {
            $email === '' => 'required',
            strlen($email) > 255 => 'too_long',
            filter_var($email, FILTER_VALIDATE_EMAIL) === false => 'not_valid',
            default => null,
        }]);

        return $email;
    }

    public static function nameProblem(Request $request): ?string
    {
        return match (true) {
            self::text($request, 'name') === '' => 'required',
            PersonText::clean(self::text($request, 'name'), 80) === null => mb_check_encoding(self::text($request, 'name'), 'UTF-8') ? 'too_long' : 'not_valid',
            PersonText::required(self::text($request, 'name'), 80) === null => 'not_valid',
            default => null,
        };
    }

    /** Text, or nothing when it is something else. */
    public static function text(Request $request, string $name): string
    {
        $value = $request->input($name);

        return is_string($value) ? $value : '';
    }

    public static function uuid(string $id): string
    {
        return Str::isUuid($id) ? Str::lower($id) : throw new ServiceError('not_found');
    }

    /** Runs a decision and says in the words of this API why it could not be made. */
    public static function decide(Closure $work): void
    {
        try {
            $work();
        } catch (ServiceError $error) {
            throw match ($error->errorCode) {
                // From App\Domain\Safety: it was decided already or no longer applies.
                'not_allowed' => new ServiceError('too_late'),
                'concert_changed', 'other_person' => new ServiceError('changed'),
                default => $error,
            };
        } finally {
            Overview::forget();
        }
    }

    private static function noteProblem(Request $request): ?string
    {
        $note = self::text($request, 'note');

        return match (true) {
            Str::trim($note) === '' => 'required',
            ! mb_check_encoding($note, 'UTF-8'), str_contains($note, "\0") => 'not_valid',
            mb_strlen(Str::trim($note)) < self::SHORTEST_NOTE => 'too_short',
            mb_strlen($note) > self::LONGEST_NOTE => 'too_long',
            default => null,
        };
    }
}
