<?php

declare(strict_types=1);

namespace Tests\Unit\Chat;

use App\Domain\Chat\VideoParts;
use App\Support\ServiceError;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Tests\Fixtures\Mp4;

class VideoPartsTest extends TestCase
{
    /** @return array{string, array<string, mixed>} the cleaned file, and what was found in it */
    private function clean(string $film): array
    {
        $path = (string) tempnam(sys_get_temp_dir(), 'film');
        try {
            file_put_contents($path, $film);
            $found = VideoParts::clean($path);

            return [(string) file_get_contents($path), $found];
        } finally {
            unlink($path);
        }
    }

    private function assertRefused(string $film, string $what = ''): void
    {
        [$from, $memory] = [microtime(true), memory_get_usage()];
        memory_reset_peak_usage();
        try {
            $this->clean($film);
            $this->fail("Not refused: {$what}");
        } catch (ServiceError $error) {
            $this->assertSame('invalid', $error->errorCode, $what);
        }
        $this->assertLessThan(3, microtime(true) - $from, $what);
        $this->assertLessThan(120_000_000, memory_get_peak_usage() - $memory, $what);
    }

    /** @return array<string, array{array<string, mixed>}> */
    public static function films(): array
    {
        return ['iPhone' => [[]], 'Android' => [['brand' => 'isom']], 'long numbers' => [['wide' => true]]];
    }

    /** @param array<string, mixed> $change */
    #[DataProvider('films')]
    public function test_everything_that_tells_about_the_person_is_gone_and_the_film_stays(array $change): void
    {
        $place = Mp4::box('udta', Mp4::box("\xA9xyz", 'SECRET+38.7223-009.1393/'), "\0\0\0\0");
        $film = Mp4::film([
            ...$change, 'moov' => $place.Mp4::box('meta', 'SECRET-PHONE'), 'trak' => $place.Mp4::box('tref', 'SECRET'), 'stbl' => Mp4::box('uuid', 'SECRET'),
            'top' => Mp4::box('uuid', 'SECRET').Mp4::box('free', 'SECRET').Mp4::box('skip', 'SECRET').Mp4::box('meta', 'SECRET').Mp4::box('what', 'SECRET').'SECR',
        ]);
        $this->assertGreaterThan(20, substr_count($film, 'SECR'));
        [$clean, $found] = $this->clean($film);
        $this->assertStringNotContainsString('SECR', $clean);
        $this->assertStringNotContainsString('ET-', $clean);
        $this->assertStringNotContainsString('udta', $clean);
        $this->assertSame(strlen($film), strlen($clean));
        // The rest of the description of the picture is needed to play it.
        $this->assertSame(strpos($film, "\0\x18\xFF\xFF"), strpos($clean, "\0\x18\xFF\xFF"));
        foreach (['vide', 'soun'] as $handler) {
            foreach ([0, 1, 2] as $turn) {
                $sample = Mp4::sample($handler, $turn);
                $this->assertSame(strpos($film, $sample), strpos($clean, $sample));
                $this->assertNotFalse(strpos($clean, $sample));
            }
        }
        // The third track is gone and the two others still have their tables.
        $this->assertSame([2, 2], [substr_count($clean, 'trak'), substr_count($clean, 'stsz')]);
        $this->assertSame(['extension' => ($change['brand'] ?? '') === 'isom' ? 'mp4' : 'mov', 'width' => 640, 'height' => 360, 'durationMs' => 2500], $found);
        // Cleaning again finds nothing more to do.
        $this->assertSame([$clean, $found], $this->clean($clean));
    }

    public function test_size_and_duration_are_as_shown(): void
    {
        $size = fn (array $change): array => array_slice(array_values($this->clean(Mp4::film($change))[1]), 1);
        $this->assertSame([360, 640, 2500], $size(['matrix' => Mp4::UPRIGHT]));
        $this->assertSame([640, 360, 2500], $size(['matrix' => [-0x10000, 0, 0, 0, -0x10000, 0, 0, 0, 0x40000000]]));
        foreach ([0, 0xFFFFFFFF, 600 * 86_401] as $unknown) {
            $this->assertSame([640, 360, null], $size(['duration' => $unknown]));
        }
        $this->assertSame([640, 360, null], $size(['wide' => true, 'duration' => -1]));
    }

    public function test_uncompressed_sound_with_samples_of_size_one_is_kept_whole(): void
    {
        $film = Mp4::film();
        // Sound of 16 bits and two channels: 4 bytes for each sample, but the table says 1.
        $sound = strpos($film, 'mp4a');
        $entry = substr_replace(substr_replace(substr($film, $sound, 74), 'sowt', 0, 4), pack('n2', 2, 16), 20, 4);
        $film = substr_replace($film, $entry, $sound, 74);
        $sizes = strpos($film, 'stsz', $sound);
        $film = substr_replace($film, pack('N2', 1, 15), $sizes + 8, 8);
        $runs = strpos($film, 'stsc', $sound);
        $film = substr_replace($film, pack('N', 5), $runs + 16, 4);
        [$clean] = $this->clean($film);
        foreach ([0, 1, 2] as $turn) {
            $at = strpos($film, Mp4::sample('soun', $turn));
            $this->assertSame(substr($film, $at, 20), substr($clean, $at, 20));
        }
        $this->assertStringNotContainsString('SECRET', $clean);
    }

    public function test_a_file_with_long_headers_and_an_open_end_works(): void
    {
        $film = Mp4::film(['wide' => true, 'top' => pack('N', 1).'uuid'.pack('J', 22).'SECRET'."\0\0\0\0".'what'.'SECRET']);
        [$clean] = $this->clean($film);
        $this->assertStringNotContainsString('SECRET', $clean);
    }

    public function test_what_is_broken_in_fragments_or_not_a_film_is_refused(): void
    {
        $film = Mp4::film();
        $cases = [
            'nothing' => '', 'only a header' => substr($film, 0, 8), 'text' => 'hello, this is no film', 'no tables' => substr($film, 0, (int) strpos($film, 'moov') - 4),
            'fragments' => Mp4::film(['top' => Mp4::box('moof', 'x')]), 'made for fragments' => Mp4::film(['moov' => Mp4::box('mvex', 'x')]),
            'only sound' => Mp4::film(['handlers' => ['soun', 'meta']]), 'only places' => Mp4::film(['handlers' => ['meta']]), 'no tracks' => Mp4::film(['handlers' => []]),
            'two sets of tables' => $film.substr($film, (int) strpos($film, 'moov') - 4), 'no width' => Mp4::film(['width' => 0]), 'too wide' => Mp4::film(['width' => 20_000]),
            'a web address' => Mp4::film(['dref' => Mp4::box('url ', pack('N', 0), "https://example.com/film\0")]),
            'two places tables' => Mp4::film(['stbl' => Mp4::box('co64', pack('N2', 0, 0))]),
            'part longer than the file' => Mp4::film(['top' => pack('N', 500).'free']), 'part too short' => Mp4::film(['top' => pack('N', 7).'free1234']),
            'long header that is negative' => Mp4::film(['top' => pack('N', 1).'free'.pack('J', -1).'12345678']),
        ];
        foreach ($cases as $what => $bytes) {
            $this->assertRefused($bytes, $what);
        }
        for ($length = 0; $length < strlen($film); $length += 7) {
            $this->assertRefused(substr($film, 0, $length), "cut off at {$length}");
        }
    }

    public function test_tables_that_point_outside_the_media_data_are_refused(): void
    {
        foreach ([false, true] as $wide) {
            $film = Mp4::film(['wide' => $wide]);
            $at = strpos($film, $wide ? 'co64' : 'stco') + 12;
            foreach ([0, 20, strlen($film) - 5, strlen($film) + 5, 2 ** 31, ...($wide ? [2 ** 60, -1, PHP_INT_MAX] : [])] as $place) {
                $this->assertRefused(substr_replace($film, $wide ? pack('J', $place) : pack('N', $place), $at, $wide ? 8 : 4), "place {$place}");
            }
        }
    }

    public function test_a_hostile_file_costs_neither_time_nor_memory(): void
    {
        $film = Mp4::film();
        $set = function (string $table, int $skip, string $bytes) use ($film): string {
            return substr_replace($film, $bytes, strpos($film, $table) + 4 + $skip, strlen($bytes));
        };
        $cases = [
            'four billion places' => $set('stco', 4, pack('N', 0xFFFFFFFF)), 'four billion sizes' => $set('stsz', 8, pack('N', 0xFFFFFFFF)),
            'four billion runs' => $set('stsc', 4, pack('N', 0xFFFFFFFF)), 'huge samples' => $set('stsz', 4, pack('N2', 0xFFFFFFFF, 0xFFFFFFFF)),
            'run from zero' => $set('stsc', 8, pack('N', 0)), 'a million tiny parts' => Mp4::film(['top' => str_repeat(Mp4::box('free'), 1_000_000)]),
            'tiny parts in a track' => Mp4::film(['trak' => str_repeat(Mp4::box('free'), 100_000)]),
            'thousands of tracks' => Mp4::film(['moov' => str_repeat(Mp4::box('trak', Mp4::box('mdia', Mp4::box('hdlr', pack('N2', 0, 0), 'vide', str_repeat("\0", 12)))), 50_000)]),
        ];
        foreach ($cases as $what => $bytes) {
            $this->assertRefused($bytes, $what);
        }
        // Everything samples and places may be, all at once, and none of the places is next to another.
        $this->assertRefused(self::largest(400_000, 2), 'the largest tables with gaps');
        $this->assertRefused(self::largest(400_001, 1), 'one place too many');
        $from = microtime(true);
        $this->clean(self::largest(400_000, 1));
        $this->assertLessThan(5, microtime(true) - $from);
    }

    /** Every chunk is one byte, and they stand `$step` apart. */
    private static function largest(int $chunks, int $step): string
    {
        $film = Mp4::film(['handlers' => ['vide'], 'mdat' => '']);
        $ftyp = substr($film, 0, 24);
        $data = Mp4::box('mdat', str_repeat('x', $chunks * $step));
        $old = strpos($film, 'stsc') - 4;
        $places = '';
        for ($i = 0; $i < $chunks; $i++) {
            $places .= pack('N', 32 + $i * $step);
        }
        $tables = Mp4::box('stsc', pack('N5', 0, 1, 1, 1, 1)).Mp4::box('stsz', pack('N3', 0, 0, $chunks), str_repeat(pack('N', 1), $chunks)).Mp4::box('stco', pack('N2', 0, $chunks), $places);
        $moov = substr($film, strpos($film, 'moov') - 4, $old - strpos($film, 'moov') + 4).$tables;
        $more = strlen($moov) - (strlen($film) - strpos($film, 'moov') + 4);
        // The parts around the tables become longer.
        foreach (['moov', 'trak', 'mdia', 'minf', 'stbl'] as $type) {
            $at = strpos($moov, $type) - 4;
            $moov = substr_replace($moov, pack('N', unpack('N', $moov, $at)[1] + $more), $at, 4);
        }

        return $ftyp.$data.$moov;
    }
}
