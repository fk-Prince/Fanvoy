<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Support\Attempts;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use SensitiveParameter;
use Throwable;

/**
 * Six-digit codes. Nothing here looks up an account, so nothing here can tell whether one exists.
 * A code belongs to a challenge that only the phone that asked for it gets. So a stranger who asks for codes for
 * someone's address, or guesses, uses up their own codes and never that person's.
 */
final class EmailCodes
{
    private const int DAY = 86_400;

    /** Sends a code and gives back its challenge. Over a limit it throws `too_many_attempts` with the seconds to wait. */
    public function send(#[SensitiveParameter] string $email, string $network, string $wideNetwork): string
    {
        $limits = self::limits($email, $network, $wideNetwork);
        Attempts::take($limits, config('fanvoy.sign_in.codes_per_hour_at_most'), function (string $name, int $most): void {
            if ($name === 'server' && Cache::add('code-server-warned', true, 60)) {
                Log::warning('The limit of sign-in emails for the whole server was reached. Someone may be abusing it.', ['per_minute' => $most]);
            }
        });

        $challenge = bin2hex(random_bytes(32));
        $code = str_pad((string) random_int(0, 999_999), 6, '0', STR_PAD_LEFT);
        DB::table('email_codes')->insert([
            'challenge_hash' => self::challengeHash($challenge), 'email_hash' => self::addressHash($email),
            'code_hash' => self::codeHash($challenge, $code), 'attempts' => 0,
            'expires_at' => Iso::instant(now()->addMinutes(config('fanvoy.sign_in.code_minutes'))),
            'created_at' => Iso::instant(now()),
        ]);

        try {
            Mail::to(self::normalize($email))->send(new SignInCodeMail($code));
        } catch (Throwable $error) {
            // A mail server repeats the address in its message, so only the kind of error is logged.
            Log::error('A sign-in email could not be sent.', ['error' => $error::class]);
            Attempts::giveBack($limits);
            throw new ServiceError('unknown');
        }

        return $challenge;
    }

    /** Uses up the code. Throws `code_wrong`, `code_expired` or `too_many_attempts`. */
    public function redeem(#[SensitiveParameter] string $email, #[SensitiveParameter] string $challenge, #[SensitiveParameter] string $code): void
    {
        $wrongToday = self::wrongKey($email);
        // The lock makes guesses for one code take turns. The problem is returned, not thrown: throwing would undo the count.
        $problem = DB::transaction(function () use ($email, $challenge, $code, $wrongToday): ?string {
            $find = fn () => DB::table('email_codes')->where('challenge_hash', self::challengeHash($challenge));
            $row = $find()->lockForUpdate()->first();
            if ($row === null || ! hash_equals($row->email_hash, self::addressHash($email)) || Carbon::parse($row->expires_at)->lte(now())) {
                return 'code_expired';
            }
            // After many wrong guesses for an address in a day, each new code allows one try. That stops guessing, but not
            // the owner of the address, who can read the code.
            $tries = RateLimiter::attempts($wrongToday) >= config('fanvoy.sign_in.wrong_codes_per_day') ? 1 : config('fanvoy.sign_in.code_attempts');
            if ($row->attempts >= $tries) {
                return 'too_many_attempts';
            }
            if (! hash_equals($row->code_hash, self::codeHash($challenge, $code))) {
                $find()->increment('attempts');
                RateLimiter::hit($wrongToday, self::DAY);

                return 'code_wrong';
            }
            $find()->delete();

            return null;
        });
        if ($problem !== null) {
            throw new ServiceError($problem);
        }
    }

    public static function forget(string $addressHash): void
    {
        DB::table('email_codes')->where('email_hash', $addressHash)->delete();
    }

    /** What the limits remember about an address. For a deleted account. */
    public static function forgetLimits(#[SensitiveParameter] string $email): void
    {
        RateLimiter::clear(self::wrongKey($email));
        RateLimiter::clear(self::limits($email, '', '')['address'][0]);
        // The rest, also of Passwords, has the network in its key, which nobody knows any more. Other stores let them run out within an hour.
        if (config('cache.default') === 'database') {
            DB::table(config('cache.stores.database.table'))->where('key', 'like', '%'.self::limitHash($email).'%')->delete();
        }
    }

    public static function normalize(string $email): string
    {
        return mb_strtolower(trim($email));
    }

    public static function addressHash(#[SensitiveParameter] string $email): string
    {
        return self::hash('address:'.self::normalize($email));
    }

    /**
     * @return array<string, array{string, int, int}> key, how many, in how many seconds
     */
    private static function limits(#[SensitiveParameter] string $email, string $network, string $wideNetwork): array
    {
        $address = self::limitHash($email);

        return [
            'server' => ['code-server', config('fanvoy.sign_in.emails_per_minute'), 60],
            'block' => ["code-block:{$wideNetwork}", config('fanvoy.sign_in.emails_per_minute_per_block'), 60],
            'minute' => ["code-minute:{$address}:{$network}", 1, 60],
            'hour' => ["code-hour:{$address}:{$network}", config('fanvoy.sign_in.codes_per_hour'), 3600],
            // Never full itself. It only tells whether these networks asked for the address before.
            'known' => ["code-known:{$address}:{$wideNetwork}", PHP_INT_MAX, 3600],
            'address' => ["code-address:{$address}", config('fanvoy.sign_in.codes_per_hour_everywhere'), 3600],
        ];
    }

    private static function wrongKey(#[SensitiveParameter] string $email): string
    {
        return 'code-wrong:'.self::limitHash($email);
    }

    /** One inbox has many spellings: name+anything, "name" in quotes, and at Gmail any dots. Only limits treat them as one. */
    public static function limitHash(#[SensitiveParameter] string $email): string
    {
        $email = self::normalize($email);
        [$name, $domain] = [Str::beforeLast($email, '@'), Str::afterLast($email, '@')];
        $name = Str::before(str_replace(['"', '\\'], '', $name), '+');
        if (in_array($domain, ['gmail.com', 'googlemail.com'], true)) {
            [$name, $domain] = [str_replace('.', '', $name), 'gmail.com'];
        }

        return self::hash("limit:{$name}@{$domain}");
    }

    private static function challengeHash(#[SensitiveParameter] string $challenge): string
    {
        return self::hash("challenge:{$challenge}");
    }

    private static function codeHash(#[SensitiveParameter] string $challenge, #[SensitiveParameter] string $code): string
    {
        return self::hash("code:{$challenge}:{$code}");
    }

    /** Keyed, because a million codes or a list of addresses are quickly tried against a plain hash. */
    private static function hash(#[SensitiveParameter] string $text): string
    {
        return hash_hmac('sha256', $text, (string) config('app.key'));
    }
}
