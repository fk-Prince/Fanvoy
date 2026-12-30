<?php

declare(strict_types=1);

namespace Tests\Feature\Storage;

use App\Support\MediaFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\DataProvider;

/** What the owner sees. */
class CommandsTest extends SupabaseTestCase
{
    /** @return array{int, string} */
    private function say(string $command, array $options = []): array
    {
        $code = Artisan::call($command, $options);
        $text = Artisan::output();
        foreach ([self::SECRET, 'key-part', 'X-Amz', 'abcd'] as $private) {
            $this->assertStringNotContainsString($private, $text);
        }

        return [$code, $text];
    }

    public function test_the_check_says_that_it_works_and_leaves_nothing_behind(): void
    {
        [$code, $text] = $this->say('fanvoy:storage-check');
        $this->assertSame(0, $code, $text);
        $this->assertStringContainsString(__('storage.works'), $text);
        $this->assertSame([], Storage::disk('supabase')->allFiles());
    }

    public function test_the_check_says_that_it_is_off_or_half_filled_in(): void
    {
        config(['filesystems.disks.supabase.secret' => '']);
        [$code, $text] = $this->say('fanvoy:storage-check');
        $this->assertSame(1, $code);
        $this->assertStringContainsString('SUPABASE_S3_SECRET', $text);
        $this->assertStringNotContainsString('SUPABASE_S3_REGION', $text);
        $this->switchOn(false);
        [$code, $text] = $this->say('fanvoy:storage-check');
        $this->assertSame(0, $code);
        $this->assertStringContainsString(__('storage.off'), $text);
        Http::assertNothingSent();
    }

    public function test_a_public_bucket_is_a_loud_failure(): void
    {
        $this->publicStatus = 200;
        [$code, $text] = $this->say('fanvoy:storage-check');
        $this->assertSame(1, $code);
        $this->assertStringContainsString('DANGER', $text);
        $this->assertSame([], Storage::disk('supabase')->allFiles());
    }

    /** @return array<string, array{string, string}> */
    public static function failures(): array
    {
        return [
            'away' => ['connection', 'unreachable'], 'wrong key' => ['SignatureDoesNotMatch', 'key'], 'no bucket' => ['NoSuchBucket', 'bucket'],
            'full' => ['EntityTooLarge', 'large'], 'something else' => ['Strange', 'other'],
        ];
    }

    #[DataProvider('failures')]
    public function test_each_failure_says_what_to_do(string $code, string $advice): void
    {
        $this->library(fn (): string => $code);
        [$exit, $text] = $this->say('fanvoy:storage-check');
        $this->assertSame(1, $exit);
        $this->assertStringContainsString(__("storage.do.{$advice}", ['bucket' => 'fanvoy']), $text);
    }

    public function test_the_line_for_the_start(): void
    {
        $this->assertStringContainsString(__('storage.brief.supabase'), $this->say('fanvoy:storage-check', ['--brief' => true])[1]);
        $this->library(fn (): string => 'connection');
        [$code, $text] = $this->say('fanvoy:storage-check', ['--brief' => true]);
        $this->assertSame([0, 1], [$code, count($this->sent)]);
        $this->assertStringContainsString(__('storage.brief.silent'), $text);
        $this->switchOn(false);
        $this->assertStringContainsString(__('storage.brief.local'), $this->say('fanvoy:storage-check', ['--brief' => true])[1]);
    }

    public function test_everything_comes_back_and_stays_until_supabase_is_switched_off(): void
    {
        Storage::disk('supabase')->put('photos/a.jpg', 'face');
        Storage::disk('supabase')->put('chat/b.mp4', 'film');
        [$code, $text] = $this->say('fanvoy:storage-back');
        $this->assertSame(0, $code, $text);
        $this->assertStringContainsString(__('storage.back.done', ['count' => 2]), $text);
        $this->assertSame(['photos/a.jpg', 'chat/b.mp4'], $this->files('local'));
        $this->assertSame('film', Storage::disk('local')->get('chat/b.mp4'));
        // Nothing is deleted there.
        $this->assertCount(2, $this->files('supabase'));
        $this->assertStringContainsString(__('storage.back.done', ['count' => 0]), $this->say('fanvoy:storage-back')[1]);

        $this->waits('chat/c.jpg');
        $this->moves();
        $this->assertCount(3, $this->files('local'));
        $this->assertStringContainsString(__('storage.stays'), $this->say('fanvoy:storage-check')[1]);

        // Off, and one day on again.
        $this->switchOn(false);
        $this->moves();
        $this->switchOn();
        $this->moves();
        $this->assertContains('chat/c.jpg', $this->files('supabase'));
    }

    public function test_the_way_back_can_be_undone(): void
    {
        $this->say('fanvoy:storage-back');
        $this->assertTrue(MediaFiles::staysHere());
        $this->say('fanvoy:storage-back', ['--undo' => true]);
        $this->assertFalse(MediaFiles::staysHere());
    }

    public function test_the_way_back_stops_when_supabase_is_away_or_the_disk_is_full(): void
    {
        Storage::disk('supabase')->put('chat/b.mp4', 'film');
        config(['fanvoy.chat.minimum_free_bytes' => PHP_INT_MAX]);
        [$code, $text] = $this->say('fanvoy:storage-back');
        $this->assertSame(1, $code);
        $this->assertStringContainsString(__('storage.back.no_room'), $text);
        $this->library(fn (): string => 'connection');
        [$code, $text] = $this->say('fanvoy:storage-back');
        $this->assertSame(1, $code);
        $this->assertStringContainsString(__('storage.back.broken'), $text);
        $this->switchOn(false);
        $this->assertSame(1, $this->say('fanvoy:storage-back')[0]);
    }
}
