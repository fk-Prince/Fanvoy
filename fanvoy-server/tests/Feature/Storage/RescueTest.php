<?php

declare(strict_types=1);

namespace Tests\Feature\Storage;

use App\Domain\Accounts\Cleanup;
use App\Models\User;
use App\Support\DeleteFromSupabase;
use App\Support\MediaFiles;
use Aws\CommandInterface;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;

/** Mistakes in the settings and in Supabase itself: no photo may be lost by them, and none may become public. */
class RescueTest extends SupabaseTestCase
{
    private function hidePhoto(User $me): TestResponse
    {
        $settings = $this->api($me, 'GET', '/settings')->json();
        $settings['privacy']['showPhoto'] = false;

        return $this->api($me, 'PUT', '/settings', $settings);
    }

    public function test_the_check_that_finds_a_public_bucket_stops_the_next_move(): void
    {
        $this->waits('chat/a.jpg');
        $this->moves();
        $this->waits('chat/b.jpg');
        $this->publicStatus = 200;
        Artisan::call('fanvoy:storage-check');
        $this->moves();
        $this->assertSame(['chat/a.jpg'], $this->files('supabase'));
    }

    public function test_another_bucket_is_looked_at_before_the_first_file(): void
    {
        $this->waits('chat/a.jpg');
        $this->moves();
        $this->waits('chat/b.jpg');
        config(['filesystems.disks.supabase.bucket' => 'other']);
        $this->publicStatus = 200;
        $this->moves();
        $this->assertSame(['chat/a.jpg'], $this->files('supabase'));
    }

    public function test_a_public_bucket_is_logged_also_soon_after_another_failure(): void
    {
        Log::spy();
        $this->waits('chat/a.jpg');
        $this->publicStatus = 500;
        $this->moves();
        $this->publicStatus = 200;
        $this->travel(2)->minutes();
        $this->moves();
        Log::shouldHaveReceived('critical')->once();
    }

    public function test_the_way_back_never_replaces_a_file_that_is_here(): void
    {
        $this->waits('chat/a.mp4', 'the whole film');
        Storage::disk('supabase')->put('chat/a.mp4', 'the wh');
        Artisan::call('fanvoy:storage-back');
        $this->assertSame('the whole film', Storage::disk('local')->get('chat/a.mp4'));
    }

    public function test_a_file_that_never_got_there_does_not_keep_the_others_there(): void
    {
        $this->library(fn (string $name, CommandInterface $command): array|string => str_ends_with((string) $command['Key'], 'film.mp4') ? 'NoSuchKey' : []);
        (new DeleteFromSupabase(['chat/film.mp4', 'chat/still.jpg']))->handle();
        $this->assertSame(['DeleteObject', 'DeleteObject'], $this->commands());
    }

    public function test_the_cleanup_goes_on_behind_a_file_it_cannot_delete(): void
    {
        foreach (['chat/a.jpg', 'chat/b.jpg'] as $i => $path) {
            Storage::disk('supabase')->put($path, 'x');
            touch(Storage::disk('supabase')->path($path), now()->subDays(3 - $i)->getTimestamp());
        }
        // Deleted by the queue between the list and this.
        $isFirst = true;
        MediaFiles::deleteUnneeded(function (string $folder, array $paths) use (&$isFirst): array {
            if ($folder === 'chat' && $isFirst) {
                $isFirst = false;
                unlink(Storage::disk('supabase')->path('chat/a.jpg'));
            }

            return [];
        });
        $this->assertSame([], $this->files('supabase'));
    }

    public function test_a_bucket_that_is_gone_does_not_make_anyone_lose_the_photo(): void
    {
        $me = User::factory()->create(['photo_path' => 'photos/me.jpg']);
        // Supabase answers 404 for the file and for the bucket.
        $this->library(fn (): string => 'NotFound');
        $this->assertCode('unknown', $this->hidePhoto($me));
        $this->assertSame('photos/me.jpg', $me->refresh()->photo_path);
    }

    public function test_a_photo_that_is_really_gone_can_be_hidden(): void
    {
        $me = User::factory()->create(['photo_path' => 'photos/me.jpg']);
        $this->library(fn (string $name): array|string => $name === 'HeadBucket' ? [] : 'NotFound');
        $this->hidePhoto($me)->assertOk();
        $this->assertNull($me->refresh()->photo_path);
    }

    public function test_emptied_keys_lose_nothing_and_are_noticed(): void
    {
        $me = User::factory()->create(['photo_path' => 'photos/me.jpg']);
        $this->waits('photos/me.jpg', 'face');
        $this->moves();
        $this->switchOn(false);
        $this->moves();

        $this->assertCode('unknown', $this->hidePhoto($me));
        $this->assertSame('photos/me.jpg', $me->refresh()->photo_path);
        $this->assertFalse(MediaFiles::health()['ok']);
        foreach ([[], ['--brief' => true]] as $options) {
            Artisan::call('fanvoy:storage-check', $options);
            $this->assertStringContainsString('fanvoy:storage-back', Artisan::output());
        }

        // The right way.
        $this->switchOn();
        Artisan::call('fanvoy:storage-back');
        $this->switchOn(false);
        $this->assertTrue(MediaFiles::health()['ok']);
        $this->hidePhoto($me)->assertOk();
        $this->assertNotNull($me->refresh()->photo_path);
    }

    public function test_the_cleanup_of_another_database_deletes_nothing_in_the_bucket(): void
    {
        Log::spy();
        $clean = fn () => app(Cleanup::class)->run();
        $lost = function (string $path): void {
            Storage::disk('supabase')->put($path, 'x');
            touch(Storage::disk('supabase')->path($path), now()->subDays(2)->getTimestamp());
        };
        $clean();
        $owner = Storage::disk('supabase')->get('owner.txt');
        $this->assertStringNotContainsString((string) DB::scalar('select current_database()'), $owner);

        $lost('chat/mine.jpg');
        Storage::disk('supabase')->put('owner.txt', 'another');
        $clean();
        $this->assertSame(['chat/mine.jpg'], $this->files('supabase'));
        Log::shouldHaveReceived('critical')->once();
        $this->assertSame(1, Artisan::call('fanvoy:storage-check'));
        $this->assertStringContainsString('owner.txt', Artisan::output());

        // As the text says, for a database that really moved to another computer.
        Storage::disk('supabase')->delete('owner.txt');
        $this->assertSame(0, Artisan::call('fanvoy:storage-check'));
        $clean();
        $this->assertSame([], $this->files('supabase'));
    }

    public function test_the_check_names_why_files_could_not_be_moved_and_ends_the_wait(): void
    {
        $this->waits('chat/film.mp4');
        $this->bucketIsKnown();
        $this->library(fn (string $name): string => $name === 'HeadObject' ? 'NotFound' : 'EntityTooLarge');
        foreach (range(1, 5) as $i) {
            $this->travel(31)->minutes();
            $this->moves();
        }
        // The tiny file of the check is small enough, so all of it works.
        Storage::fake('supabase');
        Artisan::call('fanvoy:storage-check');
        $text = Artisan::output();
        $this->assertStringContainsString('EntityTooLarge', $text);
        $this->assertStringContainsString(__('storage.do.large'), $text);
        $this->moves();
        $this->assertSame(['chat/film.mp4'], $this->files('supabase'));
    }
}
