<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Support\ServiceError;
use GdImage;

/** Makes a new JPEG from the pixels alone, so no location, camera or hidden file can travel with a photo. */
final class PhotoEncoder
{
    public const int MAXIMUM_SIDE = 1024;

    /** Checked before decoding: a small file can claim a picture that would fill the memory. A 16 megapixel camera fits. */
    private const int MAXIMUM_PIXELS = 4096 * 4096;

    public static function toJpeg(string $bytes, int $longestSide = self::MAXIMUM_SIDE): string
    {
        $size = @getimagesizefromstring($bytes);
        if ($size === false || ! in_array($size[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)
            || $size[0] < 1 || $size[1] < 1 || $size[0] * $size[1] > self::MAXIMUM_PIXELS) {
            throw new ServiceError('invalid');
        }
        $source = @imagecreatefromstring(match ($size[2]) {
            IMAGETYPE_JPEG => PhotoParts::jpeg($bytes, self::MAXIMUM_PIXELS),
            IMAGETYPE_PNG => PhotoParts::png($bytes),
            default => $bytes,
        });
        if ($source === false) {
            throw new ServiceError('invalid');
        }
        $photo = self::turn(self::shrink($source, $longestSide), self::orientation($bytes));
        ob_start();
        imagejpeg($photo, null, 85);

        return (string) ob_get_clean();
    }

    /** Onto white, because JPEG has no transparency. */
    private static function shrink(GdImage $source, int $longestSide): GdImage
    {
        [$width, $height] = [imagesx($source), imagesy($source)];
        $scale = min(1, $longestSide / max($width, $height));
        [$newWidth, $newHeight] = [max(1, (int) round($width * $scale)), max(1, (int) round($height * $scale))];
        $photo = imagecreatetruecolor($newWidth, $newHeight);
        imagefill($photo, 0, 0, (int) imagecolorallocate($photo, 255, 255, 255));
        imagecopyresampled($photo, $source, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);

        return $photo;
    }

    private static function turn(GdImage $photo, int $orientation): GdImage
    {
        // `imagerotate` turns against the clock.
        $photo = match ($orientation) {
            3 => imagerotate($photo, 180, 0),
            5, 6, 7 => imagerotate($photo, 270, 0),
            8 => imagerotate($photo, 90, 0),
            default => $photo,
        };
        match ($orientation) {
            2, 5 => imageflip($photo, IMG_FLIP_HORIZONTAL),
            4, 7 => imageflip($photo, IMG_FLIP_VERTICAL),
            default => null,
        };

        return $photo;
    }

    /** The EXIF orientation, 1 to 8. Read by hand because the exif extension is not always installed. 1 when there is none. */
    public static function orientation(string $bytes): int
    {
        $tiff = str_starts_with($bytes, "\xFF\xD8") ? self::exifOfJpeg($bytes) : self::exifOfWebp($bytes);
        if ($tiff === null || strlen($tiff) < 8) {
            return 1;
        }
        [$short, $long] = match (substr($tiff, 0, 4)) {
            "II*\0" => ['v', 'V'],
            "MM\0*" => ['n', 'N'],
            default => [null, null],
        };
        if ($short === null) {
            return 1;
        }
        $number = function (string $format, int $at) use ($tiff): int {
            $length = in_array($format, ['v', 'n'], true) ? 2 : 4;
            $raw = substr($tiff, $at, $length);

            return strlen($raw) === $length ? unpack($format, $raw)[1] : 0;
        };
        $directory = $number($long, 4);
        $entries = $number($short, $directory);
        for ($i = 0; $i < $entries; $i++) {
            $entry = $directory + 2 + $i * 12;
            if ($entry + 12 > strlen($tiff)) {
                break;
            }
            if ($number($short, $entry) === 0x0112) {
                $value = $number($short, $entry + 8);

                return $value >= 1 && $value <= 8 ? $value : 1;
            }
        }

        return 1;
    }

    private static function exifOfJpeg(string $bytes): ?string
    {
        $at = 2;
        while ($at + 4 <= strlen($bytes) && $bytes[$at] === "\xFF") {
            $marker = ord($bytes[$at + 1]);
            if ($marker === 0xFF) {
                $at++; // Padding before a marker.

                continue;
            }
            $length = unpack('n', $bytes, $at + 2)[1];
            // The picture itself starts here, or the file is broken.
            if ($marker === 0xDA || $marker === 0xD9 || $length < 2) {
                return null;
            }
            if ($marker === 0xE1 && substr($bytes, $at + 4, 6) === "Exif\0\0") {
                return substr($bytes, $at + 10, $length - 8);
            }
            $at += 2 + $length;
        }

        return null;
    }

    private static function exifOfWebp(string $bytes): ?string
    {
        if (! str_starts_with($bytes, 'RIFF') || substr($bytes, 8, 4) !== 'WEBP') {
            return null;
        }
        $at = 12;
        while ($at + 8 <= strlen($bytes)) {
            $length = unpack('V', $bytes, $at + 4)[1];
            if (substr($bytes, $at, 4) === 'EXIF') {
                $data = substr($bytes, $at + 8, $length);

                return str_starts_with($data, "Exif\0\0") ? substr($data, 6) : $data;
            }
            $at += 8 + $length + $length % 2;
        }

        return null;
    }
}
