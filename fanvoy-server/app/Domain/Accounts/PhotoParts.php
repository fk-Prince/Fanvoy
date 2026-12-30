<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Support\ServiceError;

/**
 * Puts a picture together again from only the parts that are needed to draw it, before the decoder sees it. The decoder
 * then has nothing to work on that was not checked here: no thousands of scans, no texts that unpack to gigabytes.
 */
final class PhotoParts
{
    /** A progressive JPEG draws the whole picture once per scan, and a scan can be 13 bytes. Real ones have about 10. */
    private const int MAXIMUM_SCANS = 30;

    /**
     * After every so many blocks a file may promise a mark to start again from. The decoder searches for each one, also when
     * it is not there, so 460 bytes can promise millions. One for every block of the largest photo still fits.
     */
    private const int MAXIMUM_RESTARTS = 300_000;

    /** 65 KB fit in one, so a real photo has at most some hundred. Millions of empty ones took 10 seconds. */
    private const int MAXIMUM_PARTS = 2_000;

    /** Drawn at once, or in steps. The other kinds (lossless, arithmetic) are not used in photos. */
    private const array FRAMES = [0xC0, 0xC1, 0xC2];

    /** Tables, and the two notes (JFIF, Adobe) that say how colors are stored. */
    private const array NEEDED = [0xC4, 0xDB, 0xE0, 0xEE];

    /** Zoomed-in copies, films, comments. Has a length, and is left out. */
    private const array SKIPPED = [0xE1, 0xE2, 0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9, 0xEA, 0xEB, 0xEC, 0xED, 0xEF, 0xFE];

    private const string PNG_SIGNATURE = "\x89PNG\r\n\x1A\n";

    private const array PNG_NEEDED = ['IHDR', 'PLTE', 'tRNS', 'IDAT'];

    /**
     * Any marker that is not listed above is refused. The decoder looks for the next part behind some of them without
     * regard to their length, so scans can hide there. Whatever follows the first end is cut off.
     */
    public static function jpeg(string $bytes, int $maximumPixels): string
    {
        $out = "\xFF\xD8";
        [$at, $parts, $scans, $blocks, $interval, $restarts, $size] = [2, 0, 0, 0, 0, 0, strlen($bytes)];
        // FF00 is a byte of the drawing, FFFF is filling, and D0 to D7 stand between pieces of the drawing.
        while (preg_match('/\xFF([^\x00\xD0-\xD7\xFF])/', $bytes, $found, PREG_OFFSET_CAPTURE, $at) === 1) {
            $marker = ord($found[1][0]);
            $start = $found[0][1];
            if ($scans > 0) {
                $out .= substr($bytes, $at, $start - $at); // The drawing of the scan before.
            }
            if ($marker === 0xD9) {
                break;
            }
            $length = $start + 4 <= $size ? unpack('n', $bytes, $start + 2)[1] : 0;
            $at = $start + 2 + $length;
            if ($length < 2 || $at > $size || ++$parts > self::MAXIMUM_PARTS) {
                throw new ServiceError('invalid');
            }
            if (in_array($marker, self::FRAMES, true)) {
                $blocks = $blocks === 0 ? self::blocks(substr($bytes, $start + 4, $length - 2), $maximumPixels) : throw new ServiceError('invalid');
            } elseif ($marker === 0xDD) {
                $interval = $length === 4 ? unpack('n', $bytes, $start + 4)[1] : throw new ServiceError('invalid');
            } elseif ($marker === 0xDA) {
                $restarts += $interval === 0 ? 0 : intdiv($blocks, $interval);
                if ($blocks === 0 || ++$scans > self::MAXIMUM_SCANS || $restarts > self::MAXIMUM_RESTARTS) {
                    throw new ServiceError('invalid');
                }
            } elseif (in_array($marker, self::SKIPPED, true)) {
                continue;
            } elseif (! in_array($marker, self::NEEDED, true)) {
                throw new ServiceError('invalid');
            }
            $out .= substr($bytes, $start, $length + 2);
        }
        if ($scans === 0) {
            throw new ServiceError('invalid');
        }
        if ($found === []) {
            $out .= substr($bytes, $at); // Cut off before its end. The decoder shows what there is.
        }

        return $out."\xFF\xD9";
    }

    public static function png(string $bytes): string
    {
        // The size was read at this place, whatever part is there. The decoder looks for the real header, which could say more.
        if (substr($bytes, strlen(self::PNG_SIGNATURE), 8) !== "\0\0\0\x0DIHDR") {
            throw new ServiceError('invalid');
        }
        $out = self::PNG_SIGNATURE;
        for ($at = strlen($out); $at + 12 <= strlen($bytes); $at += $length + 12) {
            $length = unpack('N', $bytes, $at)[1];
            $type = substr($bytes, $at + 4, 4);
            if ($type === 'IEND') {
                return $out.substr($bytes, $at, 12);
            }
            if (in_array($type, self::PNG_NEEDED, true)) {
                $out .= substr($bytes, $at, $length + 12);
            }
        }
        throw new ServiceError('invalid');
    }

    /** How many blocks of 8 by 8 it has. The size is checked here too, because another reader may have found another one. */
    private static function blocks(string $frame, int $maximumPixels): int
    {
        $said = strlen($frame) >= 6 ? unpack('Cdepth/nheight/nwidth/Cparts', $frame) : null;
        if ($said === null || $said['depth'] !== 8 || ! in_array($said['parts'], [1, 3, 4], true)
            || $said['width'] < 1 || $said['height'] < 1 || $maximumPixels < $said['width'] * $said['height']) {
            throw new ServiceError('invalid');
        }

        return intdiv($said['width'] + 7, 8) * intdiv($said['height'] + 7, 8);
    }
}
