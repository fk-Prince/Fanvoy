<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use SensitiveParameter;

/**
 * Reads a token signed with RS256, the only algorithm Google and Apple use for theirs. The token never gets to choose
 * how it is checked: any other algorithm is refused. Issuer, audience and time are checked by {@see ProviderTokens}.
 */
final class Jwt
{
    /** @param array<string, mixed> $claims */
    private function __construct(public readonly string $keyId, public readonly array $claims, private readonly string $signed, private readonly string $signature) {}

    /** Null when it is not a token of the expected form. Nothing in it can be trusted before `isSignedBy`. */
    public static function read(#[SensitiveParameter] string $token): ?self
    {
        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            return null;
        }
        $header = json_decode(self::decode($parts[0]) ?? '', true);
        $claims = json_decode(self::decode($parts[1]) ?? '', true);
        $signature = self::decode($parts[2]);
        if (! is_array($header) || ! is_array($claims) || $signature === null
            || ($header['alg'] ?? null) !== 'RS256' || ! is_string($header['kid'] ?? null) || isset($header['crit'])) {
            return null;
        }

        return new self($header['kid'], $claims, "{$parts[0]}.{$parts[1]}", $signature);
    }

    /** @param array<string, mixed> $jwk a public RSA key as the provider publishes it */
    public function isSignedBy(array $jwk): bool
    {
        $pem = self::pem($jwk);
        $key = $pem === null ? false : openssl_pkey_get_public($pem);
        if ($key === false || (openssl_pkey_get_details($key)['bits'] ?? 0) < 2048) {
            return false;
        }

        return openssl_verify($this->signed, $this->signature, $key, OPENSSL_ALGO_SHA256) === 1;
    }

    private static function decode(string $text): ?string
    {
        if ($text === '' || preg_match('/^[A-Za-z0-9_-]+$/D', $text) !== 1) {
            return null;
        }
        $bytes = base64_decode(strtr($text, '-_', '+/'), true);

        return $bytes === false ? null : $bytes;
    }

    /** @param array<string, mixed> $jwk */
    private static function pem(array $jwk): ?string
    {
        if (($jwk['kty'] ?? null) !== 'RSA' || ! is_string($jwk['n'] ?? null) || ! is_string($jwk['e'] ?? null)) {
            return null;
        }
        $n = self::decode($jwk['n']);
        $e = self::decode($jwk['e']);
        if ($n === null || $e === null) {
            return null;
        }
        // SubjectPublicKeyInfo: the rsaEncryption identifier, then the two numbers as a bit string.
        $numbers = self::der(0x30, self::integer($n).self::integer($e));
        $rsa = self::der(0x30, "\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01\x05\x00");
        $key = self::der(0x30, $rsa.self::der(0x03, "\x00".$numbers));

        return "-----BEGIN PUBLIC KEY-----\n".chunk_split(base64_encode($key), 64, "\n")."-----END PUBLIC KEY-----\n";
    }

    private static function integer(string $bytes): string
    {
        $bytes = ltrim($bytes, "\x00");

        // A leading zero keeps a number with its highest bit set from being read as negative.
        return self::der(0x02, $bytes === '' || ord($bytes[0]) > 0x7F ? "\x00".$bytes : $bytes);
    }

    private static function der(int $tag, string $value): string
    {
        $length = strlen($value);
        $size = $length < 0x80 ? chr($length) : (fn (string $b): string => chr(0x80 | strlen($b)).$b)(ltrim(pack('N', $length), "\x00"));

        return chr($tag).$size.$value;
    }
}
