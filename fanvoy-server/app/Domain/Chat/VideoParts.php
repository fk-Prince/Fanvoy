<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use App\Support\ServiceError;

/**
 * Takes everything out of an MP4 or MOV file that is not needed to play it: place, phone model, time of recording, and
 * tracks that note where the camera was every second. There is no video program on the server, so the file is changed in
 * place and keeps its length. The sound and picture tables point to places in the file, and those stay right.
 *
 * Only what is listed here stays. Every other part becomes an empty `free` part, and of the media data only the bytes
 * that belong to a picture or sound track are kept. So also something unknown, or left behind by an editor, is gone.
 */
final class VideoParts
{
    private const array TOP = ['ftyp', 'moov', 'mdat'];

    private const array MOOV = ['mvhd', 'trak'];

    private const array TRAK = ['tkhd', 'edts', 'tapt', 'mdia'];

    private const array MDIA = ['mdhd', 'hdlr', 'minf'];

    private const array MINF = ['vmhd', 'smhd', 'hdlr', 'dinf', 'stbl'];

    private const array STBL = ['stsd', 'stts', 'ctts', 'cslg', 'stss', 'stps', 'stsc', 'stsz', 'stco', 'co64', 'sdtp', 'sgpd', 'sbgp', 'subs'];

    /** A film in fragments has its tables in other places. Phones do not record that way. */
    private const array FRAGMENTED = ['moof', 'mvex', 'mfra', 'styp'];

    /** An hour of video has about 300,000 samples. These bound the time and memory a made-up file can take. */
    private const int MAXIMUM_PARTS = 2_000;

    private const int MAXIMUM_SAMPLES = 1_000_000;

    private const int MAXIMUM_CHUNKS = 400_000;

    private const int MAXIMUM_GAPS = 50_000;

    private const int MAXIMUM_SIDE = 16_384;

    private const int LONGEST_MS = 86_400_000;

    private const int ZEROS = 1_048_576;

    private int $partCount = 0;

    private int $samples = 0;

    private int $chunks = 0;

    /** @var array<int, int> start => end of what the kept tracks use */
    private array $used = [];

    /** @var array{int, int}|null */
    private ?array $size = null;

    /** @param resource $file */
    private function __construct(private readonly mixed $file, private readonly int $length) {}

    /** @return array{extension: 'mp4'|'mov', width: int, height: int, durationMs: ?int} as shown, so already turned */
    public static function clean(string $path): array
    {
        $file = @fopen($path, 'r+b');
        if ($file === false) {
            throw new ServiceError('unknown');
        }
        try {
            return (new self($file, (int) fstat($file)['size']))->run();
        } finally {
            fclose($file);
        }
    }

    /** @return array{extension: 'mp4'|'mov', width: int, height: int, durationMs: ?int} */
    private function run(): array
    {
        $top = $this->keep(0, $this->length, self::TOP);
        $data = array_values(array_filter($top, fn (array $p): bool => $p['type'] === 'mdat'));
        $brand = $this->read(self::only($top, 'ftyp'), 0, 4);
        $moov = $this->keep(...self::inside(self::only($top, 'moov')), names: self::MOOV);
        $duration = $this->duration(self::only($moov, 'mvhd'));
        foreach ($moov as $part) {
            if ($part['type'] === 'trak') {
                $this->track($part);
            }
        }
        if ($data === [] || $this->size === null) {
            throw new ServiceError('invalid');
        }
        $this->emptyUnused($data);

        return ['extension' => $brand === 'qt  ' ? 'mov' : 'mp4', 'width' => $this->size[0], 'height' => $this->size[1], 'durationMs' => $duration];
    }

    /** @param array{type: string, at: int, start: int, end: int} $trak */
    private function track(array $trak): void
    {
        $kind = $this->kind($trak);
        if ($kind === null) {
            $this->blank($trak);

            return;
        }
        $parts = $this->keep(...self::inside($trak), names: self::TRAK);
        $media = $this->keep(...self::inside(self::only($parts, 'mdia')), names: self::MDIA);
        $this->forgetTimes(self::only($media, 'mdhd'));
        $this->forgetName(self::only($media, 'hdlr'));
        $info = $this->keep(...self::inside(self::only($media, 'minf')), names: self::MINF);
        foreach ($info as $part) {
            match ($part['type']) {
                'hdlr' => $this->forgetName($part),
                'dinf' => $this->requireOwnData($part),
                default => null,
            };
        }
        $tables = $this->keep(...self::inside(self::only($info, 'stbl')), names: self::STBL);
        if ($kind === 'vide') {
            $this->forgetCamera(self::only($tables, 'stsd'));
        }
        $before = count($this->used);
        $this->use($tables, $kind);
        $header = self::only($parts, 'tkhd');
        $this->forgetTimes($header);
        if ($kind === 'vide' && $this->size === null && count($this->used) > $before) {
            $this->size = $this->size($header);
        }
    }

    /**
     * Picture, sound, or null for anything else, such as places (`mebx`, `gpmd`), time codes and chapters.
     *
     * @param  array{type: string, at: int, start: int, end: int}  $trak
     */
    private function kind(array $trak): ?string
    {
        foreach ($this->parts(...self::inside($trak)) as $part) {
            if ($part['type'] === 'mdia') {
                $handler = $this->read(self::only($this->parts(...self::inside($part)), 'hdlr'), 8, 4);

                return in_array($handler, ['vide', 'soun'], true) ? $handler : null;
            }
        }

        return null;
    }

    /**
     * Notes where the samples of a kept track are.
     *
     * @param  array<array{type: string, at: int, start: int, end: int}>  $tables
     */
    private function use(array $tables, string $kind): void
    {
        $wide = in_array('co64', array_column($tables, 'type'), true);
        $places = self::only($tables, $wide ? 'co64' : 'stco');
        $count = $this->number($places, 4);
        $this->chunks += $count;
        if ($this->chunks > self::MAXIMUM_CHUNKS) {
            throw new ServiceError('invalid');
        }
        $offsets = $this->numbers($places, 8, $count, $wide ? 'J' : 'N');
        [$same, $total, $sizes] = $this->sizes(self::only($tables, 'stsz'), self::only($tables, 'stsd'), $kind);

        $runs = self::only($tables, 'stsc');
        $runCount = $this->number($runs, 4);
        if ($runCount > $count) {
            throw new ServiceError('invalid');
        }
        $run = $this->numbers($runs, 8, $runCount * 3, 'N');
        if ($count > 0 && ($run[0] ?? 0) !== 1) {
            throw new ServiceError('invalid');
        }
        $sample = 0;
        for ($i = 0; $i < $runCount; $i++) {
            $first = $run[$i * 3];
            $next = $i + 1 < $runCount ? $run[$i * 3 + 3] : $count + 1;
            if ($next <= $first || $next > $count + 1) {
                throw new ServiceError('invalid');
            }
            for ($chunk = $first; $chunk < $next; $chunk++) {
                $here = min($run[$i * 3 + 1], $total - $sample);
                $bytes = 0;
                if ($same > 0) {
                    $bytes = $here * $same;
                } else {
                    for ($last = $sample + $here, $s = $sample; $s < $last; $s++) {
                        $bytes += $sizes[$s];
                    }
                }
                $sample += $here;
                $this->useBytes($offsets[$chunk - 1], $bytes);
            }
        }
    }

    /** `$bytes` is no whole number any more when two huge ones were multiplied. */
    private function useBytes(int $start, int|float $bytes): void
    {
        if ($bytes > $this->length || $start < 0 || $start > $this->length - $bytes) {
            throw new ServiceError('invalid');
        }
        if ($bytes > 0) {
            $this->used[$start] = max($this->used[$start] ?? 0, $start + (int) $bytes);
        }
    }

    /**
     * @param  array{type: string, at: int, start: int, end: int}  $table
     * @param  array{type: string, at: int, start: int, end: int}  $description
     * @return array{int, int, array<int, int>} the size that all have or 0, how many, and each size when they differ
     */
    private function sizes(array $table, array $description, string $kind): array
    {
        $same = $this->number($table, 4);
        $total = $this->number($table, 8);
        if ($same > 0) {
            return [$same === 1 && $kind === 'soun' ? $this->soundFrame($description) : $same, $total, []];
        }
        $this->samples += $total;
        if ($this->samples > self::MAXIMUM_SAMPLES) {
            throw new ServiceError('invalid');
        }

        return [0, $total, $this->numbers($table, 12, $total, 'N')];
    }

    /**
     * Some cameras write uncompressed sound and give each sample the size 1. The real size is then in the description.
     * Without this, most of the sound would look unused and be emptied.
     *
     * @param  array{type: string, at: int, start: int, end: int}  $description
     */
    private function soundFrame(array $description): int
    {
        // Behind the count of descriptions: size, type, 6 empty, reference, version, 6 empty, channels, bits.
        $entry = $this->read($description, 8, 36);
        [$version, $channels, $bits] = [unpack('n', $entry, 16)[1], unpack('n', $entry, 24)[1], unpack('n', $entry, 26)[1]];
        $frame = match (true) {
            $version === 1 && $this->number($description, 44) === 1 => $this->number($description, 52),
            $version === 2 => $this->number($description, 72),
            $version === 0 && in_array(substr($entry, 4, 4), ['sowt', 'twos', 'raw '], true) => $channels * intdiv($bits, 8),
            default => 1,
        };

        return max(1, $frame);
    }

    /**
     * Empties everything in the media data that no picture or sound uses. The samples of the removed tracks are there.
     *
     * @param  array<array{type: string, at: int, start: int, end: int}>  $data  in the order of the file
     */
    private function emptyUnused(array $data): void
    {
        ksort($this->used);
        $gaps = 0;
        $area = 0;
        $done = $data[0]['start'];
        $empty = function (int $from, int $to) use (&$gaps): void {
            if ($to > $from) {
                if (++$gaps > self::MAXIMUM_GAPS) {
                    throw new ServiceError('invalid');
                }
                $this->zero($from, $to);
            }
        };
        foreach ($this->used as $start => $end) {
            while ($start >= $data[$area]['end']) {
                $empty($done, $data[$area]['end']);
                $area++;
                if (! isset($data[$area])) {
                    throw new ServiceError('invalid');
                }
                $done = $data[$area]['start'];
            }
            if ($start < $data[$area]['start'] || $end > $data[$area]['end']) {
                throw new ServiceError('invalid');
            }
            $empty($done, $start);
            $done = max($done, $end);
        }
        for (; isset($data[$area]); $area++) {
            $empty(max($done, $data[$area]['start']), $data[$area]['end']);
        }
    }

    /**
     * Another file or a web address as the source would make every phone that plays this ask there.
     *
     * @param  array{type: string, at: int, start: int, end: int}  $dinf
     */
    private function requireOwnData(array $dinf): void
    {
        $references = self::only($this->keep(...self::inside($dinf), names: ['dref']), 'dref');
        $this->read($references, 0, 8);
        foreach ($this->parts($references['start'] + 8, $references['end']) as $entry) {
            if (($this->number($entry, 0) & 1) === 0) {
                throw new ServiceError('invalid');
            }
            $this->zero($entry['start'] + 4, $entry['end']);
        }
    }

    /**
     * @param  array{type: string, at: int, start: int, end: int}  $header
     * @return array{int, int}
     */
    private function size(array $header): array
    {
        $at = $this->isLong($header) ? 52 : 40;
        [$a, $b] = [$this->signed($header, $at), $this->signed($header, $at + 4)];
        $width = $this->number($header, $at + 36) >> 16;
        $height = $this->number($header, $at + 40) >> 16;
        if ($width < 1 || $height < 1 || $width > self::MAXIMUM_SIDE || $height > self::MAXIMUM_SIDE) {
            throw new ServiceError('invalid');
        }

        // Held upright, the phone only notes a quarter turn.
        return abs($b) > abs($a) ? [$height, $width] : [$width, $height];
    }

    /** @param array{type: string, at: int, start: int, end: int} $header */
    private function duration(array $header): ?int
    {
        $isLong = $this->isLong($header);
        $scale = $this->number($header, $isLong ? 20 : 12);
        $units = $isLong ? $this->numbers($header, 24, 1, 'J')[0] : $this->number($header, 16);
        $this->forgetTimes($header);
        // All ones means unknown.
        $ms = $scale === 0 || $units === 0xFFFFFFFF ? 0 : (int) min(self::LONGEST_MS + 1, round($units / $scale * 1000));

        return $ms < 1 || $ms > self::LONGEST_MS ? null : $ms;
    }

    /**
     * When it was recorded and changed.
     *
     * @param  array{type: string, at: int, start: int, end: int}  $header
     */
    private function forgetTimes(array $header): void
    {
        $length = $this->isLong($header) ? 16 : 8;
        $this->read($header, 4, $length);
        $this->zero($header['start'] + 4, $header['start'] + 4 + $length);
    }

    /**
     * Often says which app or camera made it.
     *
     * @param  array{type: string, at: int, start: int, end: int}  $handler
     */
    private function forgetName(array $handler): void
    {
        $this->read($handler, 0, 24);
        $this->zero($handler['start'] + 24, $handler['end']);
    }

    /**
     * The description of a picture has room for the name of the encoder. Action cameras write their own there.
     *
     * @param  array{type: string, at: int, start: int, end: int}  $descriptions
     */
    private function forgetCamera(array $descriptions): void
    {
        foreach ($this->parts($descriptions['start'] + 8, $descriptions['end']) as $entry) {
            // Behind 6 empty, reference, version: who made it. Behind sizes and the number of pictures: 32 bytes for the name.
            foreach ([[12, 4], [42, 32]] as [$at, $length]) {
                $this->read($entry, $at, $length);
                $this->zero($entry['start'] + $at, $entry['start'] + $at + $length);
            }
        }
    }

    /** @param array{type: string, at: int, start: int, end: int} $header */
    private function isLong(array $header): bool
    {
        return match ($this->read($header, 0, 1)) {
            "\0" => false,
            "\1" => true,
            default => throw new ServiceError('invalid'),
        };
    }

    /**
     * The parts with these names. All others are emptied.
     *
     * @param  array<string>  $names
     * @return list<array{type: string, at: int, start: int, end: int}>
     */
    private function keep(int $from, int $to, array $names): array
    {
        $kept = [];
        foreach ($this->parts($from, $to) as $part) {
            if (in_array($part['type'], self::FRAGMENTED, true)) {
                throw new ServiceError('invalid');
            }
            if (in_array($part['type'], $names, true)) {
                $kept[] = $part;
            } else {
                $this->blank($part);
            }
        }

        return $kept;
    }

    /** @return list<array{type: string, at: int, start: int, end: int}> `at` is the header, `start` what follows it */
    private function parts(int $from, int $to): array
    {
        $parts = [];
        for ($at = $from; $at < $to; $at = $end) {
            if ($to - $at < 8) {
                $this->zero($at, $to); // QuickTime ends some lists with four empty bytes.
                break;
            }
            if (++$this->partCount > self::MAXIMUM_PARTS) {
                throw new ServiceError('invalid');
            }
            $head = $this->bytes($at, 8);
            $length = unpack('N', $head)[1];
            $start = $at + 8;
            if ($length === 1 && $to - $at >= 16) {
                $length = unpack('J', $this->bytes($start, 8))[1];
                $start += 8;
            } elseif ($length === 0 && $to === $this->length) {
                $length = $to - $at; // Up to the end of the file.
            }
            if ($length < $start - $at || $length > $to - $at) {
                throw new ServiceError('invalid');
            }
            $end = $at + $length;
            $parts[] = ['type' => substr($head, 4, 4), 'at' => $at, 'start' => $start, 'end' => $end];
        }

        return $parts;
    }

    /**
     * @param  array<array{type: string, at: int, start: int, end: int}>  $parts
     * @return array{type: string, at: int, start: int, end: int}
     */
    private static function only(array $parts, string $type): array
    {
        $found = array_values(array_filter($parts, fn (array $p): bool => $p['type'] === $type));

        return count($found) === 1 ? $found[0] : throw new ServiceError('invalid');
    }

    /**
     * @param  array{type: string, at: int, start: int, end: int}  $part
     * @return array{int, int}
     */
    private static function inside(array $part): array
    {
        return [$part['start'], $part['end']];
    }

    /** @param array{type: string, at: int, start: int, end: int} $part */
    private function blank(array $part): void
    {
        $this->write($part['at'] + 4, 'free');
        $this->zero($part['start'], $part['end']);
    }

    private function zero(int $from, int $to): void
    {
        for (; $from < $to; $from += self::ZEROS) {
            $this->write($from, str_repeat("\0", min(self::ZEROS, $to - $from)));
        }
    }

    /** @param array{type: string, at: int, start: int, end: int} $part */
    private function number(array $part, int $at): int
    {
        return unpack('N', $this->read($part, $at, 4))[1];
    }

    /** @param array{type: string, at: int, start: int, end: int} $part */
    private function signed(array $part, int $at): int
    {
        $number = $this->number($part, $at);

        return $number >= 2 ** 31 ? $number - 2 ** 32 : $number;
    }

    /**
     * The caller has checked that `$count` is not too many.
     *
     * @param  array{type: string, at: int, start: int, end: int}  $part
     * @return array<int, int>
     */
    private function numbers(array $part, int $at, int $count, string $format): array
    {
        return $count === 0 ? [] : array_values(unpack($format.'*', $this->read($part, $at, $count * ($format === 'J' ? 8 : 4))));
    }

    /**
     * Never more than there is in this part.
     *
     * @param  array{type: string, at: int, start: int, end: int}  $part
     */
    private function read(array $part, int $at, int $length): string
    {
        if ($part['end'] < $part['start'] + $at + $length) {
            throw new ServiceError('invalid');
        }

        return $this->bytes($part['start'] + $at, $length);
    }

    private function bytes(int $at, int $length): string
    {
        $bytes = fseek($this->file, $at) === 0 ? stream_get_contents($this->file, $length) : false;

        return $bytes !== false && strlen($bytes) === $length ? $bytes : throw new ServiceError('invalid');
    }

    private function write(int $at, string $bytes): void
    {
        if (fseek($this->file, $at) !== 0 || fwrite($this->file, $bytes) !== strlen($bytes)) {
            throw new ServiceError('unknown');
        }
    }
}
