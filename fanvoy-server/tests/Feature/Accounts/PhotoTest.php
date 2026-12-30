<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\PhotoEncoder;
use App\Domain\Accounts\PhotoParts;
use App\Domain\Accounts\Photos;
use App\Models\User;
use App\Support\ServiceError;
use App\Views\PhotoUrl;
use Closure;
use Illuminate\Database\Connection;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class PhotoTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
    }

    /** Red on the left, blue on the right. */
    private static function picture(int $width = 40, int $height = 20, string $type = 'jpeg'): string
    {
        $image = imagecreatetruecolor($width, $height);
        imagefilledrectangle($image, 0, 0, intdiv($width, 2) - 1, $height, 0xFF0000);
        imagefilledrectangle($image, intdiv($width, 2), 0, $width, $height, 0x0000FF);
        ob_start();
        match ($type) {
            'png' => imagepng($image), 'webp' => imagewebp($image), 'gif' => imagegif($image), default => imagejpeg($image, null, 100)
        };

        return (string) ob_get_clean();
    }

    /** With an EXIF part that holds an orientation and a secret. */
    private static function withExif(string $jpeg, int $orientation, bool $bigEndian = true): string
    {
        [$mark, $short, $long] = $bigEndian ? ["MM\0*", 'n', 'N'] : ["II*\0", 'v', 'V'];
        $exif = "Exif\0\0".$mark.pack($long, 8).pack($short, 1).pack("{$short}2{$long}", 0x0112, 3, 1).pack("{$short}2", $orientation, 0).pack($long, 0).'GPS-SECRET';

        return substr($jpeg, 0, 2)."\xFF\xE1".pack('n', strlen($exif) + 2).$exif.substr($jpeg, 2);
    }

    /**
     * Counts the time the processor works on it and not the time that passes, and the best of three tries, because the computer
     * may be busy with something else. Work that really takes long takes long each time.
     *
     * @template T
     *
     * @param  Closure(): T  $work
     * @return T
     */
    private function quickly(Closure $work, string $what = ''): mixed
    {
        $worked = static function (): float {
            $used = getrusage();

            return $used['ru_utime.tv_sec'] + $used['ru_stime.tv_sec'] + ($used['ru_utime.tv_usec'] + $used['ru_stime.tv_usec']) / 1e6;
        };
        $best = INF;
        for ($try = 0; $try < 3 && $best >= 1; $try++) {
            $from = $worked();
            $result = $work();
            $best = min($best, $worked() - $from);
        }
        $this->assertLessThan(1, $best, $what);

        return $result;
    }

    private function upload(?User $as, string $bytes, string $name = 'me.jpg'): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeaders($as === null ? [] : ['Authorization' => 'Bearer '.$as->createToken('t')->plainTextToken])
            ->post('/api/v1/profile/photo', ['photo' => UploadedFile::fake()->createWithContent($name, $bytes)]);
    }

    private function open(string $url): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->get($url);
    }

    public function test_a_photo_is_made_anew_without_metadata_and_shown_by_its_signed_address(): void
    {
        $me = User::factory()->withoutProfile()->create();
        $url = $this->upload($me, self::withExif(self::picture(3000, 1500), 1))->assertOk()->json('photoUri');
        $answer = $this->open($url)->assertOk()->assertHeader('Content-Type', 'image/jpeg')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString('private', $answer->headers->get('Cache-Control'));
        $this->assertStringNotContainsString('public', $answer->headers->get('Cache-Control'));
        $jpeg = $answer->streamedContent();
        $this->assertSame([1024, 512, IMAGETYPE_JPEG], array_slice(getimagesizefromstring($jpeg), 0, 3));
        $this->assertStringNotContainsString('GPS-SECRET', $jpeg);
        $this->assertStringNotContainsString('Exif', $jpeg);
    }

    public function test_png_and_webp_are_accepted_and_transparency_becomes_white(): void
    {
        $me = User::factory()->create();
        $this->upload($me, self::picture(type: 'png'), 'me.png')->assertOk();
        $this->upload($me, self::picture(type: 'webp'), 'me.webp')->assertOk();
        $clear = imagecreatetruecolor(10, 10);
        imagesavealpha($clear, true);
        imagefill($clear, 0, 0, imagecolorallocatealpha($clear, 0, 0, 0, 127));
        ob_start();
        imagepng($clear);
        $made = imagecreatefromstring(PhotoEncoder::toJpeg((string) ob_get_clean()));
        $this->assertSame(0xFFFFFF, imagecolorat($made, 5, 5));
    }

    public function test_what_is_not_a_photo_is_refused(): void
    {
        $me = User::factory()->create();
        $this->withoutMiddleware(ThrottleRequests::class);
        $huge = self::picture(type: 'png');
        // Claims 50,000 by 50,000 pixels in a file of a few hundred bytes.
        $header = 'IHDR'.pack('N2', 50_000, 50_000).substr($huge, 24, 5);
        $huge = substr($huge, 0, 12).$header.pack('N', crc32($header)).substr($huge, 33);
        $this->assertSame(50_000, getimagesizefromstring($huge)[0]);
        foreach (['text' => 'hello', 'script' => '<?php echo 1;', 'gif' => self::picture(type: 'gif'), 'svg' => '<svg xmlns="http://www.w3.org/2000/svg"/>', 'cut off' => substr(self::picture(type: 'png'), 0, 40), 'bomb' => $huge, 'too heavy' => self::picture().str_repeat('x', 5_300_000)] as $what => $bytes) {
            $this->assertSame('invalid', $this->upload($me, $bytes)->json('error.code'), $what);
        }
        $this->assertCode('invalid', $this->api($me, 'POST', '/profile/photo', ['photo' => 'text']));
        $this->assertCode('not_signed_in', $this->upload(null, self::picture()));
        $this->assertNull($me->refresh()->photo_path);
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    /** A grey progressive JPEG of which each scan draws nothing, in 13 bytes. */
    private static function manyScans(int $scans, int $side = 64): string
    {
        $part = fn (int $marker, string $data): string => "\xFF".chr($marker).pack('n', strlen($data) + 2).$data;
        $table = fn (int $id, int $symbol): string => chr($id)."\x01".str_repeat("\0", 15).chr($symbol);
        $blocks = intdiv($side + 7, 8) ** 2;

        return "\xFF\xD8".$part(0xDB, "\0".str_repeat("\1", 64)).$part(0xC2, "\x08".pack('nn', $side, $side)."\x01\x01\x11\x00")
            .$part(0xC4, $table(0x00, 0).$table(0x10, 0xE0))
            .$part(0xDA, "\x01\x01\x00\x00\x00\x00").str_repeat("\0", intdiv($blocks + 7, 8))
            .str_repeat($part(0xDA, "\x01\x01\x00\x01\x3F\x00")."\x7F\xFF\x00", $scans - 1)."\xFF\xD9";
    }

    private function assertRefused(string $bytes, string $what): void
    {
        try {
            PhotoEncoder::toJpeg($bytes);
            $this->fail("Not refused: {$what}");
        } catch (ServiceError $error) {
            $this->assertSame('invalid', $error->errorCode);
        }
    }

    public function test_a_jpeg_that_draws_itself_thousands_of_times_is_refused_before_decoding(): void
    {
        $this->assertNotFalse(@imagecreatefromstring(self::manyScans(31)));
        $this->assertNotSame('', PhotoEncoder::toJpeg(self::manyScans(30)));
        $scan = "\xFF\xDA\x00\x08\x01\x01\x00\x01";
        $drawn = self::manyScans(2);
        $end = strlen($drawn) - 2;
        $inside = str_repeat(substr($drawn, (int) strrpos($drawn, $scan), -2), 3000);
        $cases = [
            'one too many' => self::manyScans(31), 'fifty thousand' => self::manyScans(50_000), 'only filling' => "\xFF\xD8".str_repeat("\xFF", 3_000_000),
            // A comment that seems to end the picture, a restart mark and filling before each scan.
            'between the parts' => str_replace($scan, "\xFF\xFE\x00\x04\xFF\xD9\xFF\xD0\xFF\xFF{$scan}", self::manyScans(31)),
        ];
        // Reserved marks, a late height, a second beginning, arithmetic tables and frames of other kinds. The decoder reads on behind some without their length.
        foreach ([0x01, 0x02, 0x4F, 0xBF, 0xC3, 0xC5, 0xC8, 0xC9, 0xCC, 0xD8, 0xDC, 0xDE, 0xF0, 0xFD] as $marker) {
            $cases[dechex($marker)] = substr_replace($drawn, "\xFF".chr($marker).pack('n', 2 + strlen($inside)).$inside, $end, 0);
        }
        foreach ([0, 1] as $length) {
            $cases["length {$length}"] = substr_replace($drawn, "\xFF\xFE".pack('n', $length).$inside, $end, 0);
        }
        // 60 bytes more promise 30 times 262,144 pieces, and the decoder searches for each.
        $cases['restarts'] = str_replace("\xFF\xC4", "\xFF\xDD\x00\x04\x00\x01\xFF\xC4", self::manyScans(30, 4096));
        $cases['two frames'] = str_replace("\xFF\xC4", substr($drawn, (int) strpos($drawn, "\xFF\xC2"), 13)."\xFF\xC4", $drawn);
        foreach ($cases as $what => $bytes) {
            $this->quickly(fn () => $this->assertRefused($bytes, (string) $what), (string) $what);
        }
        // The size counts as the decoder will read it, whatever another reader found.
        $this->assertNotSame('', PhotoParts::jpeg($drawn, 64 * 64));
        $this->expectException(ServiceError::class);
        PhotoParts::jpeg($drawn, 64 * 64 - 1);
    }

    public function test_millions_of_empty_parts_are_refused_at_once(): void
    {
        $photo = self::picture();
        $with = fn (string $part, int $times): string => substr_replace($photo, str_repeat($part, $times), 2, 0);
        $this->assertNotSame('', PhotoEncoder::toJpeg($with("\xFF\xFE\x00\x02", 1_000)));
        foreach (["\xFF\xFE\x00\x02", "\xFF\xDB\x00\x02"] as $part) {
            $bytes = $with($part, 2_500_000);
            $this->quickly(fn () => $this->assertRefused($bytes, bin2hex($part)));
        }
    }

    public function test_a_png_cannot_hide_its_real_size_behind_another_part(): void
    {
        $png = self::picture(5000, 4000, 'png');
        $small = 'juNk'.pack('N2', 10, 10)."\x08\x02\0\0\0";
        $photo = substr_replace($png, pack('N', 13).$small.pack('N', crc32($small)), 8, 0);
        // This is what the first check sees. The decoder would make 20 million pixels.
        $this->assertSame([10, 10], array_slice(getimagesizefromstring($photo), 0, 2));
        $this->expectException(ServiceError::class);
        PhotoEncoder::toJpeg($photo);
    }

    public function test_scans_hidden_in_a_part_that_is_left_out_are_never_drawn(): void
    {
        $drawn = self::manyScans(2, 1024);
        $scan = substr($drawn, (int) strrpos($drawn, "\xFF\xDA"), -2);
        $part = "\xFF\xE5".pack('n', 2 + 4000 * strlen($scan)).str_repeat($scan, 4000);
        $photo = substr_replace($drawn, str_repeat($part, 5), -2, 0);
        $this->assertSame(PhotoEncoder::toJpeg($drawn), $this->quickly(fn (): string => PhotoEncoder::toJpeg($photo)));
    }

    public function test_texts_in_a_png_are_not_unpacked(): void
    {
        $png = self::picture(type: 'png');
        $text = 'zTXt'."k\0\0".gzcompress(str_repeat('a', 7_900_000), 9);
        $chunk = pack('N', strlen($text) - 4).$text.pack('N', crc32($text));
        $photo = substr_replace($png, str_repeat($chunk, 50), 33, 0);
        $this->assertSame(PhotoEncoder::toJpeg($png), $this->quickly(fn (): string => PhotoEncoder::toJpeg($photo)));
    }

    public function test_a_photo_that_was_cut_off_shows_what_there_is(): void
    {
        $photo = self::picture(400, 300);
        $half = imagecreatefromstring(PhotoEncoder::toJpeg(substr($photo, 0, (int) (strlen($photo) * 0.6))));
        $whole = imagecreatefromstring(PhotoEncoder::toJpeg($photo));
        $this->assertSame([400, 300], [imagesx($half), imagesy($half)]);
        $this->assertSame(imagecolorat($whole, 5, 5), imagecolorat($half, 5, 5));
    }

    public function test_an_ordinary_progressive_photo_with_a_film_after_it_works(): void
    {
        $image = imagecreatefromstring(self::picture(400, 300));
        imageinterlace($image, true);
        ob_start();
        imagejpeg($image);
        $photo = self::withExif((string) ob_get_clean(), 6).str_repeat("film \xFF\xDA", 1000);
        $this->assertSame([300, 400], array_slice(getimagesizefromstring(PhotoEncoder::toJpeg($photo)), 0, 2));
    }

    public function test_five_photos_a_minute_and_thirty_a_day(): void
    {
        $me = User::factory()->create();
        $sent = 0;
        for ($minute = 0; $minute < 8; $minute++) {
            for ($i = 0; $i < 6; $i++) {
                $answer = $this->upload($me, self::picture());
                $sent += $answer->status() === 200 ? 1 : 0;
            }
            $this->assertSame('too_many_attempts', $answer->json('error.code'));
            $minute === 0 && $this->assertEqualsWithDelta(60, $answer->json('error.retryAfter'), 2);
            $this->travel(61)->seconds();
        }
        $this->assertSame(30, $sent);
        $this->upload(User::factory()->create(), self::picture())->assertOk();
    }

    public function test_only_two_photos_are_decoded_at_once(): void
    {
        $me = User::factory()->create();
        // Locks of the test's own connection would not be in its way, so these are held by others.
        $others = array_map(function (int $place): Connection {
            config(["database.connections.other{$place}" => config('database.connections.pgsql')]);

            return DB::connection("other{$place}");
        }, Photos::PLACES);
        $hold = fn (int $i): bool => $others[$i]->scalar('select pg_try_advisory_lock(?)', [Photos::PLACES[$i]]);
        $this->assertTrue($hold(0));
        $this->upload($me, self::picture())->assertOk();
        // The test itself is one long transaction, which keeps the place it took. A request ends its own.
        DB::rollBack();
        $this->assertTrue($hold(1));
        DB::beginTransaction();
        $me = User::factory()->create();
        $this->upload($me, self::picture())->assertStatus(429)->assertJsonPath('error.retryAfter', 10);
        // As when that program is killed: nothing is tidied up, the connection is just gone.
        DB::purge('other'.Photos::PLACES[1]);
        unset($others[1]);
        $this->upload($me, self::picture())->assertOk();
        DB::purge('other'.Photos::PLACES[0]);
    }

    public function test_the_picture_is_turned_the_way_the_camera_was_held(): void
    {
        // Where the red half (the left of the stored pixels) must end up.
        $red = [1 => 'left', 2 => 'right', 3 => 'right', 4 => 'left', 5 => 'top', 6 => 'top', 7 => 'bottom', 8 => 'bottom'];
        foreach ($red as $orientation => $side) {
            foreach ([true, false] as $bigEndian) {
                $bytes = self::withExif(self::picture(), $orientation, $bigEndian);
                $this->assertSame($orientation, PhotoEncoder::orientation($bytes));
                $made = imagecreatefromstring(PhotoEncoder::toJpeg($bytes));
                $upright = in_array($side, ['top', 'bottom'], true);
                $this->assertSame($upright ? [20, 40] : [40, 20], [imagesx($made), imagesy($made)]);
                [$x, $y] = match ($side) {
                    'left' => [4, 10], 'right' => [35, 10], 'top' => [10, 4], 'bottom' => [10, 35]
                };
                $color = imagecolorsforindex($made, imagecolorat($made, $x, $y));
                $this->assertGreaterThan(200, $color['red'], "orientation {$orientation}");
            }
        }
    }

    public function test_mirrored_pictures_keep_top_and_bottom_right(): void
    {
        // Red above, blue below, so the four mirrored cases can be told from the plain turns.
        $image = imagecreatetruecolor(40, 20);
        imagefilledrectangle($image, 0, 0, 40, 9, 0xFF0000);
        imagefilledrectangle($image, 0, 10, 40, 20, 0x0000FF);
        ob_start();
        imagejpeg($image, null, 100);
        $jpeg = (string) ob_get_clean();
        foreach ([1 => [20, 3], 2 => [20, 3], 3 => [20, 16], 4 => [20, 16], 5 => [3, 20], 6 => [16, 20], 7 => [16, 20], 8 => [3, 20]] as $orientation => [$x, $y]) {
            $made = imagecreatefromstring(PhotoEncoder::toJpeg(self::withExif($jpeg, $orientation)));
            $this->assertGreaterThan(200, imagecolorsforindex($made, imagecolorat($made, $x, $y))['red'], "orientation {$orientation}");
        }
    }

    public function test_broken_exif_does_no_harm(): void
    {
        $good = self::withExif(self::picture(), 6);
        for ($length = 0; $length < 60; $length++) {
            $this->assertContains(PhotoEncoder::orientation(substr($good, 0, $length)), [1, 6]);
        }
        $this->assertSame(1, PhotoEncoder::orientation(self::withExif(self::picture(), 99)));
        $this->assertSame(1, PhotoEncoder::orientation("RIFF\0\0\0\0WEBPEXIF\xFF\xFF\xFF\xFF"));
        $this->assertSame(1, PhotoEncoder::orientation(''));
    }

    public function test_a_new_photo_replaces_the_old_file_and_its_address(): void
    {
        $me = User::factory()->create();
        $old = $this->upload($me, self::picture())->json('photoUri');
        $new = $this->upload($me, self::picture(30, 30))->json('photoUri');
        $this->assertCount(1, Storage::disk('local')->allFiles());
        $this->assertCode('not_found', $this->open($old));
        $this->open($new)->assertOk();
        $this->api($me, 'DELETE', '/profile/photo')->assertNoContent();
        $this->assertSame([], Storage::disk('local')->allFiles());
        $this->assertCode('not_found', $this->open($new));
        $this->api($me, 'DELETE', '/profile/photo')->assertNoContent();
    }

    public function test_an_address_cannot_be_made_up_or_kept(): void
    {
        [$me, $other] = User::factory()->count(2)->create();
        $url = $this->upload($me, self::picture())->json('photoUri');
        $this->assertCode('not_found', $this->open(strtok($url, '?')));
        $this->assertCode('not_found', $this->open(str_replace($me->id, $other->id, $url)));
        $this->assertCode('not_found', $this->open($url.'0'));
        $this->travel(8)->days();
        $this->assertCode('not_found', $this->open($url));
        $me->update(['suspended_at' => now()]);
        $this->assertCode('not_found', $this->open(PhotoUrl::of($me->refresh())));
    }

    public function test_hiding_the_photo_ends_the_links_others_have(): void
    {
        [$me, $other] = User::factory()->count(2)->create();
        $this->upload($me, self::picture())->assertOk();
        $link = $this->api($other, 'GET', "/users/{$me->id}")->json('photoUri');
        $this->open($link)->assertOk();

        $settings = $this->api($me, 'GET', '/settings')->json();
        $settings['privacy']['showPhoto'] = false;
        $this->api($me, 'PUT', '/settings', $settings)->assertOk();
        $this->api($other, 'GET', "/users/{$me->id}")->assertJsonPath('photoUri', null);
        $this->assertCode('not_found', $this->open($link));
        // The owner still sees it, and there is still one file.
        $this->open($this->api($me, 'GET', '/profile')->json('photoUri'))->assertOk();
        $this->assertCount(1, Storage::disk('local')->allFiles());
    }
}
