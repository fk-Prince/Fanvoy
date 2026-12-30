<?php

declare(strict_types=1);

namespace Tests\Feature\Storage;

use App\Models\Admin;
use App\Models\Group;
use App\Models\Report;
use App\Models\User;
use App\Support\MediaFiles;
use App\Views\MediaView;
use App\Views\PhotoUrl;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;

/** Who gets the way to a file that is only in Supabase. */
class ReadTest extends SupabaseTestCase
{
    private User $me;

    private User $ana;

    private Group $group;

    protected function setUp(): void
    {
        parent::setUp();
        [$this->me, $this->ana] = User::factory()->count(2)->create()->all();
        $this->group = $this->group($this->concert(), $this->ana, [$this->me]);
    }

    private function open(string $url): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->get($url);
    }

    private function photoOf(User $user, string $disk): string
    {
        $path = "photos/{$user->id}.jpg";
        Storage::disk($disk)->put($path, 'face');
        $user->forceFill(['photo_path' => $path])->save();

        return $path;
    }

    public function test_a_photo_comes_from_here_and_later_from_supabase(): void
    {
        $path = $this->photoOf($this->ana, 'local');
        $url = PhotoUrl::of($this->ana);
        $this->assertSame('face', $this->open($url)->assertOk()->streamedContent());
        touch(Storage::disk('local')->path($path), time() - 120);
        $this->moves();
        $answer = $this->open($url)->assertStatus(302);
        $this->assertStringContainsString($path.'?expiration='.now()->addMinutes(10)->getTimestamp(), $answer->headers->get('Location'));
        $this->assertStringContainsString('private', $answer->headers->get('Cache-Control'));
        $this->assertStringContainsString('max-age=300', $answer->headers->get('Cache-Control'));
        // The checks come first.
        $this->assertCode('not_found', $this->open($url.'0'));
        $this->ana->forceFill(['suspended_at' => now()])->save();
        $this->assertCode('not_found', $this->open($url));
    }

    public function test_the_real_address_lives_ten_minutes_and_holds_no_secret(): void
    {
        $this->library(fn (): string => 'connection');
        $url = MediaFiles::answer('chat/a.mp4', 9999)->getTargetUrl();
        $this->assertStringStartsWith('https://abcd.storage.supabase.co/storage/v1/s3/fanvoy/chat/a.mp4?', $url);
        $this->assertStringContainsString('X-Amz-Expires=600', $url);
        $this->assertStringContainsString('X-Amz-Signature=', $url);
        $this->assertStringNotContainsString(self::SECRET, $url);
        $this->assertStringNotContainsStringIgnoringCase('checksum', $url);
        // Nobody was asked for it, so a Supabase that is away cannot slow a request.
        $this->assertSame([], $this->sent);
    }

    public function test_only_members_get_the_way_to_a_chat_video(): void
    {
        Storage::disk('supabase')->put('chat/a.mp4', 'film');
        $message = $this->message($this->group, $this->ana, 'chat/a.mp4');
        $url = MediaView::of($message, $this->me->id)['uri'];
        $this->assertStringContainsString('chat/a.mp4?expiration=', $this->open($url)->assertStatus(302)->headers->get('Location'));
        $this->assertCode('not_found', $this->open(MediaView::of($message, User::factory()->create()->id)['uri']));
        $this->block($this->ana, $this->me);
        $this->assertCode('not_found', $this->open($url));
    }

    public function test_hiding_a_photo_that_is_only_in_supabase_ends_the_old_links(): void
    {
        $old = $this->photoOf($this->me, 'supabase');
        $link = PhotoUrl::of($this->me);
        $this->hidePhoto()->assertOk();
        $new = $this->me->refresh()->photo_path;
        $this->assertNotSame($old, $new);
        $this->assertSame([$new], $this->files('supabase'));
        $this->assertCode('not_found', $this->open($link));
        $this->open(PhotoUrl::of($this->me))->assertStatus(302);
    }

    public function test_when_the_copy_fails_the_photo_and_the_setting_stay(): void
    {
        $old = $this->photoOf($this->me, 'supabase');
        $this->library(fn (): string => 'connection');
        $this->assertCode('unknown', $this->hidePhoto());
        $this->assertSame($old, $this->me->refresh()->photo_path);
        $this->assertTrue($this->me->setting('privacy', 'showPhoto'));
        $this->assertNotContains('DeleteObject', $this->commands());
    }

    public function test_a_photo_that_is_nowhere_does_not_stop_anyone_from_hiding_it(): void
    {
        $this->me->forceFill(['photo_path' => 'photos/lost.jpg'])->save();
        $this->hidePhoto()->assertOk();
        $this->assertNull($this->me->refresh()->photo_path);
    }

    private function hidePhoto(): TestResponse
    {
        $settings = $this->api($this->me, 'GET', '/settings')->json();
        $settings['privacy']['showPhoto'] = false;

        return $this->api($this->me, 'PUT', '/settings', $settings);
    }

    public function test_a_moderator_is_sent_there_and_the_page_may_show_it(): void
    {
        Storage::disk('supabase')->put('chat/a.mp4', 'film');
        $message = $this->message($this->group, $this->ana, 'chat/a.mp4');
        $report = Report::query()->create(['reporter_id' => $this->me->id, 'target_type' => 'message', 'target_id' => $message->id, 'reason' => 'other', 'media_path' => 'chat/a.mp4']);
        $path = "/admin/report-media/{$report->id}";
        $this->assertStringNotContainsString('chat/a.mp4', (string) $this->open($path)->headers->get('Location'));
        $admin = Admin::query()->create(['email' => 'mod@example.com', 'name' => 'Mod', 'password' => 'a-long-password']);
        $answer = $this->actingAs($admin, 'admin')->get($path)->assertStatus(302);
        $this->assertStringContainsString('chat/a.mp4?expiration=', $answer->headers->get('Location'));
        $this->assertStringContainsString('no-store', $answer->headers->get('Cache-Control'));
        $policy = $answer->headers->get('Content-Security-Policy');
        $this->assertStringContainsString("img-src 'self' https://abcd.storage.supabase.co; media-src 'self' https://abcd.storage.supabase.co;", $policy);

        $this->switchOn(false);
        $answer = $this->actingAs($admin, 'admin')->get($path)->assertNotFound();
        $this->assertStringContainsString("img-src 'self'; media-src 'self';", $answer->headers->get('Content-Security-Policy'));
    }
}
