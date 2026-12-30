<?php

declare(strict_types=1);

namespace Tests\Fixtures;

/** Small films, made by hand as a phone makes them: the media data first, then the tables that point into it. */
final class Mp4
{
    public const array UPRIGHT = [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000];

    public const array PLAIN = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];

    public static function box(string $type, string ...$content): string
    {
        $content = implode('', $content);

        return pack('N', 8 + strlen($content)).$type.$content;
    }

    /**
     * An iPhone film: picture, sound and a track with places, one sample of each in turn. It holds `SECRET` wherever a real
     * one tells something about the person.
     *
     * @param  array<string, mixed>  $change
     */
    public static function film(array $change = []): string
    {
        $o = [
            'brand' => 'qt  ', 'wide' => false, 'matrix' => self::PLAIN, 'width' => 640, 'height' => 360, 'duration' => 1500,
            'handlers' => ['vide', 'soun', 'meta'], 'top' => '', 'moov' => '', 'trak' => '', 'stbl' => '', 'dref' => self::box('url ', pack('N', 1)),
            'mdat' => 'SECRET-LEFT-BEHIND', ...$change,
        ];
        $file = self::box('ftyp', $o['brand'], pack('N', 512), 'isommp42');
        $data = $o['mdat'];
        $start = strlen($file) + 8;
        $tracks = [];
        foreach ([0, 1, 2] as $turn) {
            foreach ($o['handlers'] as $i => $handler) {
                $sample = self::sample($handler, $turn);
                $tracks[$i][] = [$start + strlen($data), strlen($sample)];
                $data .= $sample;
            }
        }
        $moov = self::box('mvhd', self::times($o['wide']), pack('N', 600), $o['wide'] ? pack('J', $o['duration']) : pack('N', $o['duration']), str_repeat("\0", 80));
        foreach ($tracks as $i => $samples) {
            $moov .= self::track($o['handlers'][$i], $samples, $o);
        }

        return $file.self::box('mdat', $data).self::box('moov', $moov, $o['moov']).$o['top'];
    }

    public static function sample(string $handler, int $turn): string
    {
        return match ($handler) {
            'vide' => "picture-{$turn}-".str_repeat('p', 40 + $turn),
            'soun' => "sound-{$turn}-".str_repeat('s', 20 + $turn),
            default => "SECRET-PLACE-{$turn}",
        };
    }

    /** @param array<array{int, int}> $samples */
    private static function track(string $handler, array $samples, array $o): string
    {
        $wide = $o['wide'];
        $tkhd = self::box('tkhd', self::times($wide), pack('N2', 1, 0), $wide ? pack('J', 900) : pack('N', 900), str_repeat("\0", 16),
            pack('N9', ...$o['matrix']), pack('N2', $o['width'] << 16, $o['height'] << 16));
        $places = array_column($samples, 0);
        // As an action camera writes it: who made it, and the name of its encoder.
        $picture = self::box('avc1', str_repeat("\0", 12), 'SECR', str_repeat("\0", 26), str_pad("\x11SECRET-CAMERA AVC", 32, "\0"), "\0\x18\xFF\xFF");
        $stbl = self::box('stbl',
            self::box('stsd', pack('N2', 0, 1), $handler === 'vide' ? $picture : self::box('mp4a', str_repeat("\0", 70))),
            self::box('stts', pack('N4', 0, 1, count($samples), 100)),
            self::box('stsc', pack('N5', 0, 1, 1, 1, 1)),
            self::box('stsz', pack('N3', 0, 0, count($samples)), pack('N*', ...array_column($samples, 1))),
            $wide ? self::box('co64', pack('N2', 0, count($samples)), pack('J*', ...$places)) : self::box('stco', pack('N2', 0, count($samples)), pack('N*', ...$places)),
            $o['stbl'],
        );

        return self::box('trak', $tkhd, self::box('mdia',
            self::box('mdhd', self::times($wide), pack('N', 600), $wide ? pack('J', 900) : pack('N', 900), pack('N', 0)),
            self::box('hdlr', pack('N2', 0, 0), $handler, str_repeat("\0", 12), "SECRET-APP\0"),
            self::box('minf', self::box('dinf', self::box('dref', pack('N2', 0, 1), $o['dref'])), $stbl),
        ), $o['trak']);
    }

    /** Version, and when it was made and changed. */
    private static function times(bool $wide): string
    {
        return $wide ? pack('N', 1 << 24).'SECRET-1SECRET-2' : pack('N', 0).'SECR'.'ET-3';
    }
}
