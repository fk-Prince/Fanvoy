<?php

declare(strict_types=1);

namespace Tests\Feature\Storage;

use App\Domain\Accounts\Cleanup;
use App\Domain\Accounts\Photos;
use App\Models\User;
use App\Support\DeleteFromSupabase;
use App\Support\MediaFiles;
use Aws\Api\DateTimeResult;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/** How files get to Supabase, and that none is lost on the way. */
class MoveTest extends SupabaseTestCase
{
    public function test_without_keys_everything_stays_on_this_computer(): void
    {
        $this->switchOn(false);
        $this->waits('chat/a.jpg');
        $this->moves();
        MediaFiles::delete(['chat/none.jpg']);
        $this->assertSame([['chat/a.jpg'], []], [$this->files('local'), $this->files('supabase')]);
        $this->assertNull(MediaFiles::answer('chat/none.jpg'));
        $this->assertFalse(MediaFiles::exists('chat/none.jpg'));
        $health = MediaFiles::health();
        $this->assertSame(['local', true, 0], [$health['mode'], $health['ok'], $health['waitingFiles']]);
        $this->assertGreaterThan(0, $health['freeBytes']);
        Http::assertNothingSent();
    }

    public function test_one_missing_value_keeps_it_off(): void
    {
        config(['filesystems.disks.supabase.secret' => ' ']);
        $this->assertFalse(MediaFiles::isOn());
        $this->assertSame(['SUPABASE_S3_SECRET'], MediaFiles::missing());
    }

    public function test_finished_files_move_and_new_ones_wait(): void
    {
        $this->waits('photos/a.jpg', 'face');
        $this->waits('chat/b.mp4', 'film');
        Storage::disk('local')->put('chat/new.jpg', 'x');
        $this->assertFalse(MediaFiles::health()['ok']);
        $this->moves();
        $this->assertSame(['chat/new.jpg'], $this->files('local'));
        $this->assertSame(['photos/a.jpg', 'chat/b.mp4'], $this->files('supabase'));
        $this->assertSame('film', Storage::disk('supabase')->get('chat/b.mp4'));
        $health = MediaFiles::health();
        $this->assertSame(['supabase', true, 0], [$health['mode'], $health['ok'], $health['waitingFiles']]);
        // The scheduler has stopped.
        $this->travel(16)->minutes();
        $this->assertFalse(MediaFiles::health()['ok']);
    }

    public function test_the_schedule_moves_files_every_minute(): void
    {
        $this->waits('chat/a.jpg');
        $this->artisan('schedule:test', ['--name' => 'media:move-to-supabase'])->assertSuccessful();
        $this->assertSame(['chat/a.jpg'], $this->files('supabase'));
    }

    public function test_a_file_that_someone_is_reading_stays_until_the_answer_is_sent(): void
    {
        $this->waits('chat/a.mp4');
        $answer = MediaFiles::answer('chat/a.mp4');
        $this->moves();
        $this->assertSame([['chat/a.mp4'], ['chat/a.mp4']], [$this->files('local'), $this->files('supabase')]);
        $this->assertSame(200, $answer->getStatusCode());
        $this->app->terminate();
        $this->moves();
        $this->assertSame([], $this->files('local'));
        $this->assertSame(302, MediaFiles::answer('chat/a.mp4')->getStatusCode());
    }

    public function test_only_one_mover_works_at_a_time(): void
    {
        $this->waits('chat/a.jpg');
        $other = fopen(Storage::disk('local')->path('mover.lock'), 'c');
        $this->assertTrue(flock($other, LOCK_EX | LOCK_NB));
        $this->moves();
        $this->assertSame([], $this->files('supabase'));
        fclose($other);
        $this->moves();
        $this->assertSame(['chat/a.jpg'], $this->files('supabase'));
    }

    /** Deletes the file here while it is being sent. */
    private function vanishingFile(string $path): void
    {
        $this->waits($path, 'bytes');
        $this->bucketIsKnown();
        $isThere = false;
        $this->library(function (string $name) use ($path, &$isThere): array|string {
            if ($name === 'PutObject') {
                $isThere = true;
                unlink(Storage::disk('local')->path($path));
            }

            return $name === 'HeadObject' ? ($isThere ? ['ContentLength' => 5] : 'NotFound') : [];
        });
        $this->moves();
    }

    public function test_a_file_deleted_during_the_upload_is_taken_back(): void
    {
        $this->vanishingFile('chat/gone.jpg');
        $this->assertSame('DeleteObject', array_last($this->commands()));
        $this->assertStringEndsWith('/fanvoy/chat/gone.jpg', $this->sent[array_key_last($this->sent)][1]->getUri()->getPath());
    }

    public function test_what_the_database_still_names_is_never_taken_back(): void
    {
        User::factory()->create(['photo_path' => 'photos/used.jpg']);
        $this->vanishingFile('photos/used.jpg');
        $this->assertContains('PutObject', $this->commands());
        $this->assertNotContains('DeleteObject', $this->commands());
    }

    public function test_an_upload_that_arrives_cut_off_changes_nothing_here(): void
    {
        $this->waits('chat/a.jpg', 'bytes');
        $this->bucketIsKnown();
        $sizes = 0;
        $this->library(function (string $name) use (&$sizes): array|string {
            return $name !== 'HeadObject' ? [] : ($sizes++ === 0 ? 'NotFound' : ['ContentLength' => 3]);
        });
        $this->moves();
        $this->assertSame(['chat/a.jpg'], $this->files('local'));
        $this->assertFalse(MediaFiles::health()['ok']);
    }

    public function test_a_failure_keeps_the_files_waits_longer_each_time_and_is_logged_once(): void
    {
        Log::spy();
        $this->waits('chat/a.jpg');
        $this->bucketIsKnown();
        $this->library(fn (string $name): string => $name === 'HeadObject' ? 'NotFound' : 'EntityTooLarge');
        $tries = [];
        for ($minute = 0; $minute < 40; $minute++) {
            $before = count($this->sent);
            $this->moves();
            count($this->sent) > $before && $tries[] = $minute;
            $this->travel(1)->minutes();
        }
        $this->assertSame([0, 1, 3, 7, 15, 31], $tries);
        $this->assertSame(['chat/a.jpg'], $this->files('local'));
        $this->assertSame([false, 1], [MediaFiles::health()['ok'], MediaFiles::health()['waitingFiles']]);
        Log::shouldHaveReceived('error')->once()->withArgs(fn (string $text, array $more): bool => $more === ['reason' => 'EntityTooLarge', 'waiting' => 1]);

        // It works again.
        Storage::fake('supabase');
        $this->travel(30)->minutes();
        $this->moves();
        $this->assertSame([], $this->files('local'));
        $this->assertTrue(MediaFiles::health()['ok']);
    }

    public function test_a_supabase_that_does_not_answer_is_asked_once_and_not_for_every_file(): void
    {
        foreach (range(1, 5) as $i) {
            $this->waits("chat/{$i}.jpg");
        }
        $this->library(fn (): string => 'connection');
        $this->moves();
        $this->assertCount(1, $this->sent);
        $this->assertCount(5, $this->files('local'));
    }

    public function test_an_idle_server_still_notices_that_supabase_has_stopped(): void
    {
        $this->moves();
        $this->assertTrue(MediaFiles::health()['ok']);
        $this->library(fn (): string => 'connection');
        $this->moves();
        $this->assertTrue(MediaFiles::health()['ok']);
        $this->travel(11)->minutes();
        $this->moves();
        $this->assertFalse(MediaFiles::health()['ok']);
    }

    public function test_nothing_moves_to_a_bucket_that_is_public_or_perhaps_public(): void
    {
        Log::spy();
        $this->waits('chat/a.jpg');
        foreach ([200, 302, 500] as $this->publicStatus) {
            Cache::flush();
            $this->moves();
            $this->assertSame([], $this->files('supabase'), "HTTP {$this->publicStatus}");
            $this->assertFalse(MediaFiles::health()['ok']);
        }
        Log::shouldHaveReceived('critical')->twice();
        // Both names of the project are tried.
        Http::assertSent(fn ($request): bool => str_starts_with($request->url(), 'https://abcd.storage.supabase.co/storage/v1/object/public/fanvoy/check/'));
        $this->publicStatus = 400;
        Cache::flush();
        $this->moves();
        Http::assertSent(fn ($request): bool => str_starts_with($request->url(), 'https://abcd.supabase.co/storage/v1/object/public/fanvoy/check/'));
        $this->assertSame(['chat/a.jpg'], $this->files('supabase'));
    }

    public function test_deleting_is_done_here_at_once_and_in_supabase_by_the_queue(): void
    {
        Queue::fake();
        $this->waits('chat/a.jpg');
        MediaFiles::delete([3 => 'chat/a.jpg']);
        $this->assertSame([], $this->files('local'));
        Queue::assertPushed(DeleteFromSupabase::class, fn (DeleteFromSupabase $job): bool => $job->paths === ['chat/a.jpg']);
    }

    public function test_a_failed_deletion_in_supabase_disturbs_nobody(): void
    {
        $this->library(fn (): string => 'connection');
        $this->waits('chat/a.jpg');
        MediaFiles::delete(['chat/a.jpg']);
        $this->assertSame([], $this->files('local'));
        $this->assertSame(['DeleteObject'], $this->commands());
    }

    public function test_the_cleanup_looks_in_both_places(): void
    {
        User::factory()->create(['photo_path' => 'photos/used.jpg']);
        foreach (['local', 'supabase'] as $disk) {
            foreach (['photos/used.jpg' => 25, 'photos/lost.jpg' => 25, 'chat/lost.mp4' => 25, 'chat/new.jpg' => 23, 'check/left.jpg' => 25] as $path => $hours) {
                Storage::disk($disk)->put($path, 'x');
                touch(Storage::disk($disk)->path($path), now()->subHours($hours)->getTimestamp());
            }
        }
        app(Cleanup::class)->run();
        foreach (['local', 'supabase'] as $disk) {
            $this->assertSame(['photos/used.jpg', 'chat/new.jpg'], $this->files($disk), $disk);
            $this->assertSame([], Storage::disk($disk)->files('check'));
        }
    }

    public function test_the_cleanup_takes_dates_from_the_list_and_keeps_what_has_none(): void
    {
        $old = now()->subDays(2)->toIso8601String();
        $this->library(fn (string $name, $command): array|string => match (true) {
            $name === 'HeadObject' => 'NotFound',
            $name === 'ListObjectsV2' && $command['Prefix'] === 'chat/' => ['Contents' => [
                ['Key' => 'chat/old.jpg', 'Size' => 1, 'LastModified' => new DateTimeResult($old)], ['Key' => 'chat/undated.jpg', 'Size' => 1],
            ]],
            default => [],
        });
        app(Cleanup::class)->run();
        $this->assertSame(['HeadObject', 'PutObject', 'ListObjectsV2', 'ListObjectsV2', 'ListObjectsV2', 'DeleteObject'], $this->commands());
        $this->assertStringEndsWith('/chat/old.jpg', $this->sent[5][1]->getUri()->getPath());
    }

    public function test_a_supabase_that_does_not_answer_does_not_stop_the_cleanup_here(): void
    {
        $this->waits('chat/lost.jpg', minutes: 3000);
        $this->library(fn (): string => 'connection');
        app(Cleanup::class)->run();
        $this->assertSame([], $this->files('local'));
    }

    public function test_when_the_database_fails_no_file_is_deleted(): void
    {
        foreach (['local', 'supabase'] as $disk) {
            Storage::disk($disk)->put('chat/a.jpg', 'x');
            touch(Storage::disk($disk)->path('chat/a.jpg'), now()->subDays(2)->getTimestamp());
        }
        try {
            MediaFiles::deleteUnneeded(fn () => throw new RuntimeException('no answer'));
            $this->fail('Nobody would hear of it.');
        } catch (RuntimeException) {
            $this->assertSame([['chat/a.jpg'], ['chat/a.jpg']], [$this->files('local'), $this->files('supabase')]);
        }
    }

    public function test_requests_hold_nothing_that_supabase_does_not_know(): void
    {
        $this->waits('chat/a.mov');
        $this->bucketIsKnown();
        $heads = 0;
        $this->library(function (string $name) use (&$heads): array|string {
            return $name !== 'HeadObject' ? [] : ($heads++ === 0 ? 'NotFound' : ['ContentLength' => 5]);
        });
        $this->moves();
        MediaFiles::copy('chat/a.mov', 'chat/b.mov');
        $this->assertSame(['HeadObject', 'PutObject', 'HeadObject', 'HeadObject', 'CopyObject'], $this->commands());
        foreach ($this->sent as [$name, $request]) {
            $this->assertStringStartsWith('https://abcd.storage.supabase.co/storage/v1/s3/fanvoy/', (string) $request->getUri());
            $this->assertSame([], preg_grep('/acl|checksum/i', array_keys($request->getHeaders())), $name);
        }
        $this->assertSame('video/quicktime', $this->sent[1][1]->getHeaderLine('Content-Type'));
    }

    public function test_a_database_transaction_that_is_undone_deletes_nothing(): void
    {
        $this->waits('photos/a.jpg');
        try {
            DB::transaction(function (): void {
                Photos::deleteAfterCommit('photos/a.jpg');
                throw new RuntimeException;
            });
        } catch (RuntimeException) {
        }
        $this->assertSame(['photos/a.jpg'], $this->files('local'));
    }
}
