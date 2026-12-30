<?php

declare(strict_types=1);

namespace App\Domain\Concerts;

/** A public web page over a secure connection. It is stored and shown, and never opened by this server. */
final class OfficialLink
{
    private const array PRIVATE_ENDINGS = ['localhost', 'localdomain', 'local', 'internal', 'intranet', 'lan', 'home', 'corp', 'arpa', 'onion'];

    /** @return ?string the link to store, or null when it is not acceptable */
    public static function clean(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $link = str_replace(' ', '%20', Input::trim($value));
        // Browsers read a backslash as a slash, and hidden characters can make an address look like another one.
        if (Input::length($link) > 500 || preg_match('/[\p{Z}\p{Cc}\p{Cf}\\\\]/u', $link) !== 0) {
            return null;
        }
        if (preg_match('~^https://([^/?#@:]+)(?::(\d{1,5}))?([/?#].*)?$~iDs', $link, $part) !== 1) {
            return null;
        }
        $host = self::publicHost($part[1]);
        $port = $part[2] ?? '';
        if ($host === null || ($port !== '' && ((int) $port < 1 || (int) $port > 65_535))) {
            return null;
        }
        $stored = "https://{$host}".($port === '' ? '' : ":{$port}").($part[3] ?? '');

        return Input::length($stored) > 500 ? null : $stored;
    }

    /** @return ?string the host as networks spell it, in plain letters (`xn--` for others), so that it cannot pass for another one */
    private static function publicHost(string $host): ?string
    {
        // Also turns look-alike digits and dots into plain ones, so that they cannot hide an IP address.
        $ascii = idn_to_ascii($host, IDNA_NONTRANSITIONAL_TO_ASCII, INTL_IDNA_VARIANT_UTS46);
        // Also reads addresses that were typed as `xn--`.
        $shown = $ascii === false ? false : idn_to_utf8($ascii, IDNA_NONTRANSITIONAL_TO_UNICODE, INTL_IDNA_VARIANT_UTS46);
        if ($ascii === false || $shown === false || strlen($ascii) > 253) {
            return null;
        }
        $ascii = strtolower($ascii);
        $labels = explode('.', $ascii);
        $ending = $labels[count($labels) - 1];
        foreach ($labels as $label) {
            if (preg_match('/^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/D', $label) !== 1) {
                return null;
            }
        }

        foreach (explode('.', $shown) as $label) {
            if (LookAlike::isDeceptive($label, ! str_starts_with($ending, 'xn--'))) {
                return null;
            }
        }

        // An IP address, however it is written, ends in a number.
        return count($labels) > 1 && preg_match('/^([a-z]{2,63}|xn--[a-z0-9-]+)$/D', $ending) === 1
            && ! in_array($ending, self::PRIVATE_ENDINGS, true) ? $ascii : null;
    }
}
