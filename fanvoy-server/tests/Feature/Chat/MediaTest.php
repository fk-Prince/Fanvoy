<?php

declare(strict_types=1);

namespace Tests\Feature\Chat;

use App\Domain\Accounts\Cleanup;
use App\Domain\Chat\ChatMedia;
use App\Models\Block;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Http\Exceptions\PostTooLargeException;
use Illuminate\Http\Middleware\ValidatePostSize;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\Fixtures\Mp4;
use Tests\TestCase;

class MediaTest extends TestCase
{
    private User $me;

    private User $ana;

    private User $ben;

    private Concert $concert;

    private Group $group;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        // A test must not depend on how full this computer is.
        config(['fanvoy.chat.minimum_free_bytes' => 0]);
        $this->travelTo('2026-01-20T12:00:00Z');
        [$this->me, $this->ana, $this->ben] = User::factory()->count(3)->create()->all();
        $this->concert = $this->concert();
        $this->group = $this->group($this->concert, $this->ana, [$this->ben, $this->me]);
    }

    private static function jpeg(int $width = 40, int $height = 20): string
    {
        ob_start();
        imagejpeg(imagecreatetruecolor($width, $height));
        $jpeg = (string) ob_get_clean();
        $exif = "Exif\0\0II*\0".pack('V', 8).pack('v', 0).pack('V', 0).'SECRET';

        return substr($jpeg, 0, 2)."\xFF\xE1".pack('n', strlen($exif) + 2).$exif.substr($jpeg, 2);
    }

    /** @param array<string, mixed> $more */
    private function upload(?User $as, string|UploadedFile|null $media, array $more = [], ?string $poster = null): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $file = fn (string $bytes, string $name): UploadedFile => UploadedFile::fake()->createWithContent($name, $bytes);

        return $this->withoutToken()->withHeaders($as === null ? [] : ['Authorization' => 'Bearer '.$as->createToken('t')->plainTextToken])
            ->post("/api/v1/groups/{$this->group->id}/media", array_filter([
                'clientId' => (string) Str::uuid(), 'text' => '', 'media' => is_string($media) ? $file($media, 'x.txt') : $media,
                'poster' => $poster === null ? null : $file($poster, 'p.jpg'), ...$more,
            ], fn (mixed $v): bool => $v !== null));
    }

    /** @param array<string, string> $headers */
    private function open(string $url, array $headers = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->get($url, $headers);
    }

    /** @return array<string, mixed> the media of that message as this person sees it */
    private function seen(User $as, string $id): array
    {
        return collect($this->api($as, 'GET', "/groups/{$this->group->id}/messages")->assertOk()->json())->firstWhere('id', $id)['media'];
    }

    /** @return array<string> */
    private static function files(): array
    {
        return Storage::disk('local')->allFiles();
    }

    public function test_a_photo_is_made_anew_without_metadata(): void
    {
        $answer = $this->upload($this->me, self::jpeg(3200, 1600), ['text' => ' At the gate '])->assertOk()->json();
        $this->assertSame('At the gate', $answer['text']);
        $this->assertSame(['photo', null, 1600, 800, null], [$answer['media']['kind'], $answer['media']['posterUri'], $answer['media']['width'], $answer['media']['height'], $answer['media']['durationMs']]);
        $this->assertStringContainsString('/photo.jpg?', $answer['media']['uri']);
        $file = $this->open($answer['media']['uri'])->assertOk()->assertHeader('Content-Type', 'image/jpeg')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString('sandbox', $file->headers->get('Content-Security-Policy'));
        $this->assertStringContainsString('private', $file->headers->get('Cache-Control'));
        $this->assertStringNotContainsString('public', $file->headers->get('Cache-Control'));
        $this->assertStringNotContainsString('SECRET', $file->streamedContent());
        $this->assertSame([1600, 800, IMAGETYPE_JPEG], array_slice(getimagesizefromstring($file->streamedContent()), 0, 3));
        // The endings that a moderator's page accepts.
        $this->assertMatchesRegularExpression('#^chat/\w{40}\.jpg$#', self::files()[0]);
    }

    public function test_a_video_is_cleaned_and_its_size_comes_from_the_file(): void
    {
        $film = Mp4::film(['matrix' => Mp4::UPRIGHT, 'moov' => Mp4::box('udta', 'SECRET')]);
        $answer = $this->upload($this->me, $film, ['width' => 5, 'durationMs' => 5], self::jpeg(1600, 800))->assertOk()->json();
        $this->assertSame('', $answer['text']);
        $media = $answer['media'];
        $this->assertSame(['video', 360, 640, 2500], [$media['kind'], $media['width'], $media['height'], $media['durationMs']]);
        $file = $this->open($media['uri'])->assertOk()->assertHeader('Content-Type', 'video/quicktime')->assertHeader('Accept-Ranges', 'bytes');
        $this->assertStringNotContainsString('SECR', $file->streamedContent());
        $this->assertSame(strlen($film), strlen($file->streamedContent()));
        $poster = $this->open($media['posterUri'])->assertOk()->assertHeader('Content-Type', 'image/jpeg')->streamedContent();
        $this->assertSame([800, 400], array_slice(getimagesizefromstring($poster), 0, 2));
        $this->assertStringNotContainsString('SECRET', $poster);

        $media = $this->upload($this->me, Mp4::film(['brand' => 'mp42']), poster: 'no picture')->assertOk()->json('media');
        $this->assertNull($media['posterUri']);
        $this->open($media['uri'])->assertOk()->assertHeader('Content-Type', 'video/mp4');
        $endings = array_map(fn (string $f): string => pathinfo($f, PATHINFO_EXTENSION), self::files());
        sort($endings);
        $this->assertSame(['jpg', 'mov', 'mp4'], $endings);
        // Only names that belong to it.
        $id = Message::query()->where('media_path', 'like', '%.mp4')->value('id');
        $this->assertNull(ChatMedia::file($id, $this->me->id, 'video.mov'));
        $this->assertNull(ChatMedia::file($id, $this->me->id, 'poster.jpg'));
        $this->assertNotNull(ChatMedia::file($id, $this->me->id, 'video.mp4'));
    }

    public function test_what_is_no_photo_or_video_is_refused_and_leaves_nothing(): void
    {
        $this->withoutMiddleware(ThrottleRequests::class);
        config(['fanvoy.chat.maximum_photo_bytes' => 100_000, 'fanvoy.chat.maximum_video_bytes' => 100_000]);
        $broken = fn (int $error): UploadedFile => new UploadedFile(__FILE__, 'a.mp4', 'video/mp4', $error, true);
        $cases = [
            ['invalid', 'hello'], ['invalid', ''], ['invalid', '<?php echo 1;'], ['invalid', null], ['invalid', substr(Mp4::film(), 0, 200)], ['invalid', "\xFF\xD8\xFF nothing"],
            ['invalid', self::jpeg().str_repeat('x', 100_000)], ['media_too_large', Mp4::film(['mdat' => str_repeat('x', 100_000)])],
            ['media_too_large', $broken(UPLOAD_ERR_INI_SIZE)], ['invalid', $broken(UPLOAD_ERR_PARTIAL)], ['unknown', $broken(UPLOAD_ERR_CANT_WRITE)],
        ];
        foreach ($cases as $i => [$code, $media]) {
            $answer = $this->upload($this->me, $media);
            $this->assertSame($code, $answer->json('error.code'), "case {$i}");
        }
        $this->assertCode('invalid', $this->upload($this->me, self::jpeg(), ['clientId' => 'x']));
        $this->assertCode('invalid', $this->upload($this->me, self::jpeg(), ['text' => str_repeat('a', 2001)]));
        $this->assertSame([], self::files());
        $this->assertSame(0, Message::query()->count());
    }

    public function test_more_than_php_takes_is_too_large_only_here(): void
    {
        Route::post('/api/v1/groups/{group}/other', fn () => throw new PostTooLargeException)->middleware('api');
        $this->app->bind(ValidatePostSize::class, fn () => new class
        {
            public function handle(mixed $request, \Closure $next): mixed
            {
                return str_ends_with($request->path(), '/media') ? throw new PostTooLargeException : $next($request);
            }
        });
        $this->assertCode('media_too_large', $this->upload($this->me, self::jpeg()));
        $this->assertCode('invalid', $this->api($this->me, 'POST', "/groups/{$this->group->id}/other"));
    }

    public function test_an_almost_full_disk_takes_no_more(): void
    {
        config(['fanvoy.chat.minimum_free_bytes' => PHP_INT_MAX]);
        $this->assertCode('unknown', $this->upload($this->me, self::jpeg()));
        $this->assertSame([], self::files());
    }

    public function test_only_members_of_an_open_group_can_send(): void
    {
        $stranger = User::factory()->create();
        $this->assertCode('not_signed_in', $this->upload(null, self::jpeg()));
        $this->assertCode('not_allowed', $this->upload($stranger, self::jpeg()));
        $this->assertCode('profile_required', $this->upload(User::factory()->withoutProfile()->create(), self::jpeg()));
        Block::query()->create(['blocker_id' => $this->ben->id, 'blocked_id' => $stranger->id]);
        $this->assertCode('not_found', $this->upload($stranger, self::jpeg()));
        $url = $this->upload($this->me, self::jpeg())->assertOk()->json('media.uri');
        $before = self::files();
        $this->group->update(['status' => 'closed']);
        $this->assertCode('group_closed', $this->upload($this->me, self::jpeg()));
        $this->open($url)->assertOk();
        $this->group->update(['status' => 'open']);
        $this->concert->update(['status' => 'cancelled']);
        $this->assertCode('concert_closed', $this->upload($this->me, self::jpeg()));
        $this->open($url)->assertOk();
        $this->assertSame($before, self::files());
    }

    public function test_sending_again_stores_nothing_twice(): void
    {
        $id = (string) Str::uuid();
        $first = $this->upload($this->me, Mp4::film(), ['clientId' => $id], self::jpeg())->assertOk()->json();
        $files = self::files();
        $this->assertCount(2, $files);
        $this->assertSame($first, $this->upload($this->me, Mp4::film(), ['clientId' => $id], self::jpeg())->assertOk()->json());
        // Someone else's id.
        $this->assertCode('invalid', $this->upload($this->ben, self::jpeg(), ['clientId' => $id]));
        $this->assertSame($files, self::files());
        $this->assertSame(1, Message::query()->count());
    }

    public function test_a_message_deleted_while_it_is_sent_again_does_not_come_back_without_its_photo(): void
    {
        $id = (string) Str::uuid();
        $this->upload($this->me, self::jpeg(), ['clientId' => $id, 'text' => 'Look'])->assertOk();
        $deleted = false;
        // Right after the first look, which still found it.
        DB::listen(function (QueryExecuted $query) use ($id, &$deleted): void {
            if (! $deleted && str_starts_with($query->sql, 'select exists') && str_contains($query->sql, '"messages"')) {
                $deleted = true;
                DB::table('messages')->where('id', $id)->delete();
            }
        });
        $this->assertCode('unknown', $this->upload($this->me, self::jpeg(), ['clientId' => $id, 'text' => 'Look']));
        $this->assertTrue($deleted);
        $this->assertSame(0, Message::query()->count());
        $this->assertSame('photo', $this->upload($this->me, self::jpeg(), ['clientId' => $id, 'text' => 'Look'])->assertOk()->json('media.kind'));
    }

    public function test_only_files_of_a_message_that_was_never_stored_are_discarded(): void
    {
        $columns = ChatMedia::store(UploadedFile::fake()->createWithContent('a', Mp4::film()), UploadedFile::fake()->createWithContent('b', self::jpeg()));
        $this->assertCount(2, self::files());
        $row = Message::query()->create(['group_id' => $this->group->id, 'sender_id' => $this->me->id, 'text' => '', 'sent_at' => now(), ...$columns]);
        ChatMedia::discard($columns);
        $this->assertCount(2, self::files());
        $row->delete();
        ChatMedia::discard($columns);
        $this->assertSame([], self::files());
    }

    public function test_the_address_works_only_for_its_viewer_and_is_the_same_all_day(): void
    {
        $id = $this->upload($this->me, self::jpeg())->json('id');
        [$mine, $anas] = [$this->seen($this->me, $id)['uri'], $this->seen($this->ana, $id)['uri']];
        $this->assertNotSame($mine, $anas);
        $this->assertCode('not_found', $this->open(strtok($mine, '?')));
        $this->assertCode('not_found', $this->open(str_replace($this->me->id, $this->ana->id, $mine)));
        $this->assertCode('not_found', $this->open(str_replace('photo.jpg', 'video.mp4', $mine)));
        $this->assertCode('not_found', $this->open($mine.'0'));
        $this->travelTo('2026-01-20T23:59:00Z');
        $this->assertSame($mine, $this->seen($this->me, $id)['uri']);
        $this->travelTo('2026-01-21T23:59:00Z');
        $this->open($mine)->assertOk();
        $this->travelTo('2026-01-22T00:01:00Z');
        $this->assertCode('not_found', $this->open($mine));
        $this->open($this->seen($this->me, $id)['uri'])->assertOk();
    }

    public function test_access_ends_at_once_with_leaving_removal_block_suspension_and_deletion(): void
    {
        $id = $this->upload($this->me, Mp4::film(), poster: self::jpeg())->json('id');
        $urls = $this->seen($this->ben, $id);
        $check = function (bool $works) use ($urls): void {
            foreach (['uri', 'posterUri'] as $which) {
                $answer = $this->open($urls[$which]);
                $works ? $answer->assertOk() : $this->assertCode('not_found', $answer);
            }
        };
        $check(true);
        $membership = Membership::query()->where('group_id', $this->group->id)->where('user_id', $this->ben->id)->firstOrFail();
        foreach (['left', 'removed', 'requested', 'declined'] as $status) {
            $membership->update(['status' => $status]);
            $check(false);
        }
        $membership->update(['status' => 'member']);
        $check(true);
        foreach ([[$this->ben, $this->me], [$this->me, $this->ben]] as [$from, $to]) {
            $block = Block::query()->create(['blocker_id' => $from->id, 'blocked_id' => $to->id]);
            $check(false);
            $block->delete();
        }
        // A block with someone else in the group does not matter for this photo.
        Block::query()->create(['blocker_id' => $this->ben->id, 'blocked_id' => $this->ana->id]);
        $check(true);
        $this->ben->update(['suspended_at' => now()]);
        $check(false);
        $this->ben->update(['suspended_at' => null]);
        // As with words: what a suspended person sent stays.
        $this->me->update(['suspended_at' => now()]);
        $check(true);
        Message::query()->whereKey($id)->delete();
        $check(false);
    }

    public function test_parts_of_a_video_can_be_asked_for(): void
    {
        $url = $this->upload($this->me, Mp4::film())->json('media.uri');
        $whole = $this->open($url)->streamedContent();
        $size = strlen($whole);
        foreach ([
            'bytes=0-1' => [0, 1], 'bytes=10-19' => [10, 19], 'bytes=100-' => [100, $size - 1], 'bytes=-5' => [$size - 5, $size - 1], 'bytes=0-999999' => [0, $size - 1],
        ] as $range => [$from, $to]) {
            $part = $this->open($url, ['Range' => $range])->assertStatus(206)->assertHeader('Content-Range', "bytes {$from}-{$to}/{$size}")
                ->assertHeader('Content-Length', (string) ($to - $from + 1))->assertHeader('Content-Type', 'video/quicktime');
            $this->assertSame(substr($whole, $from, $to - $from + 1), $part->streamedContent(), $range);
        }
        $this->open($url, ['Range' => "bytes={$size}-"])->assertStatus(416)->assertHeader('Content-Range', "bytes */{$size}");
        foreach (['bytes=0-1,5-6', 'bytes=5-1', 'lines=1-2', 'bytes=-'] as $whatever) {
            $this->assertSame($whole, $this->open($url, ['Range' => $whatever])->assertStatus(200)->streamedContent());
        }
        $tag = $this->open($url)->headers->get('ETag');
        $this->open($url, ['If-None-Match' => $tag])->assertStatus(304);
        $this->open($url, ['Range' => 'bytes=0-1', 'If-Range' => $tag])->assertStatus(206);
        $this->open($url, ['Range' => 'bytes=0-1', 'If-Range' => '"other"'])->assertStatus(200);
        // Never a part for someone who may not see it.
        $this->assertCode('not_found', $this->open($url.'0', ['Range' => 'bytes=0-1']));
    }

    public function test_twenty_a_minute_and_a_hundred_and_fifty_a_day(): void
    {
        $sent = 0;
        for ($minute = 0; $minute < 9; $minute++) {
            for ($i = 0; $i < 21; $i++) {
                // Tries that fail count too, and are quick.
                $answer = $this->upload($this->me, 'text');
                $sent += $answer->json('error.code') === 'invalid' ? 1 : 0;
            }
            $this->assertSame('too_many_attempts', $answer->json('error.code'));
            $minute === 0 && $this->assertEqualsWithDelta(60, $answer->json('error.retryAfter'), 2);
            $this->travel(61)->seconds();
        }
        $this->assertSame(150, $sent);
        $this->assertGreaterThan(80_000, $answer->json('error.retryAfter'));
        $this->upload($this->ben, self::jpeg())->assertOk();
    }

    public function test_opening_media_counts_per_viewer_and_made_up_addresses_per_network(): void
    {
        $id = $this->upload($this->me, self::jpeg())->json('id');
        [$mine, $anas] = [$this->seen($this->me, $id)['uri'], $this->seen($this->ana, $id)['uri']];
        $left = fn (string $url): int => (int) $this->open($url)->headers->get('X-RateLimit-Remaining');
        $this->assertSame(1199, $left($mine));
        $this->assertSame(1198, $left($mine));
        $this->assertSame(1199, $left($anas));
        // Addresses with someone's id but no valid signature use up only the network's share of made-up ones.
        for ($i = 0; $i < 240; $i++) {
            $this->assertCode('not_found', $this->open($mine.'0'));
        }
        $this->assertCode('too_many_attempts', $this->open($mine.'0'));
        $this->assertSame(1197, $left($mine));
        // The general share of this network was not touched.
        $this->assertSame(239, $left('/api/v1/artists'));
    }

    public function test_the_cleanup_deletes_only_old_files_that_nothing_names(): void
    {
        $disk = Storage::disk('local');
        $kept = $this->upload($this->me, Mp4::film(), poster: self::jpeg())->json('id');
        $reported = Message::query()->findOrFail($this->upload($this->me, self::jpeg())->json('id'));
        $row = Message::query()->findOrFail($kept);
        // As after a failure between storing the file and the message.
        foreach (['chat/lost.jpg', 'chat/lost.mov', 'chat/new.jpg'] as $path) {
            $disk->put($path, 'x');
        }
        Report::query()->create(['reporter_id' => $this->ana->id, 'target_type' => 'message', 'target_id' => $reported->id, 'reason' => 'other', 'media_path' => $reported->media_path]);
        $path = $reported->media_path;
        $reported->delete();
        foreach ($disk->files('chat') as $file) {
            touch($disk->path($file), now()->subHours($file === 'chat/new.jpg' ? 23 : 25)->getTimestamp());
        }
        app(Cleanup::class)->run();
        $this->assertEqualsCanonicalizing([$row->media_path, $row->media_poster_path, $path, 'chat/new.jpg'], $disk->files('chat'));
        Report::query()->update(['media_path' => null]);
        $row->delete();
        app(Cleanup::class)->run();
        $this->assertSame(['chat/new.jpg'], $disk->files('chat'));
    }

    public function test_a_photo_reported_and_deleted_during_the_cleanup_is_kept(): void
    {
        $row = Message::query()->findOrFail($this->upload($this->me, self::jpeg())->json('id'));
        $path = $row->media_path;
        touch(Storage::disk('local')->path($path), now()->subDays(2)->getTimestamp());
        $done = false;
        // Right after the first question. If that were the one about reports, the file would be lost.
        DB::listen(function (QueryExecuted $query) use (&$done, $row, $path): void {
            if (! $done && preg_match('/^select "media_path" from "(messages|reports)"/', $query->sql) === 1) {
                $done = true;
                Report::query()->create(['reporter_id' => $this->ana->id, 'target_type' => 'message', 'target_id' => $row->id, 'reason' => 'other', 'media_path' => $path]);
                $row->delete();
            }
        });
        app(Cleanup::class)->run();
        $this->assertTrue($done);
        $this->assertTrue(Storage::disk('local')->exists($path));
        app(Cleanup::class)->run();
        $this->assertTrue(Storage::disk('local')->exists($path));
    }
}
