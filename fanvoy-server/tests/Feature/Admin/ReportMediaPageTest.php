<?php

declare(strict_types=1);

namespace Tests\Feature\Admin;

use App\Models\Group;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;

/** A moderator looks at a reported photo or video. */
class ReportMediaPageTest extends AdminTestCase
{
    private const string BYTES = '0123456789';

    private User $me;

    private User $ana;

    private Group $group;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        [$this->me, $this->ana] = User::factory()->count(2)->create()->all();
        $this->group = $this->group($this->concert(), $this->ana, [$this->me]);
    }

    private function media(string $kind, string $text = '', string $ending = 'jpg'): Message
    {
        $path = 'chat/'.Str::random(40).".{$ending}";
        Storage::disk('local')->put($path, self::BYTES);

        return Message::query()->create([
            'id' => (string) Str::uuid(), 'group_id' => $this->group->id, 'sender_id' => $this->ana->id, 'text' => $text, 'sent_at' => now(),
            'media_kind' => $kind, 'media_path' => $path, 'media_width' => 40, 'media_height' => 30,
        ]);
    }

    private function reported(Message $message): Report
    {
        $this->report($this->me, 'message', $message->id);

        return Report::query()->where('target_id', $message->id)->sole();
    }

    public function test_a_photo_without_words_is_shown_closed_at_first(): void
    {
        $around = $this->media('video', ending: 'mp4');
        $this->travel(1)->seconds();
        $photo = $this->media('photo');
        $report = $this->reported($photo);
        $page = $this->open("/reports/message/{$photo->id}")->assertOk()
            ->assertSeeInOrder(['Video', __('admin.evidence.reported'), 'Photo', __('admin.report.show_media.photo')])
            ->assertSee("/admin/report-media/{$report->id}", false)->assertDontSee(__('admin.report.erased_text'))->assertDontSee(__('admin.report.media_gone'));
        $html = $page->getContent();
        $this->assertStringContainsString('<details class="media">', $html);
        $this->assertStringNotContainsString('<p class="written"></p>', $html);
        $this->assertStringNotContainsString('<video', $html);
        foreach ([$photo, $around] as $message) {
            $this->assertStringNotContainsString($message->media_path, $html);
        }
        $this->assertStringContainsString("media-src 'self'", (string) $page->headers->get('Content-Security-Policy'));
    }

    public function test_the_file_can_be_opened_also_after_the_message_is_deleted(): void
    {
        $photo = $this->media('photo', 'With words');
        $report = $this->reported($photo);
        $this->decide("/reports/message/{$photo->id}/delete_message")->assertSessionHas('done');
        $this->open("/reports/message/{$photo->id}")->assertSee('With words')->assertSee(__('admin.report.show_media.photo'));

        $file = $this->open("/report-media/{$report->id}")->assertOk()->assertHeader('Content-Type', 'image/jpeg')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertSame(self::BYTES, $file->streamedContent());
        $this->assertStringContainsString('no-store', (string) $file->headers->get('Cache-Control'));
        $this->assertStringNotContainsString('public', (string) $file->headers->get('Cache-Control'));
        $this->assertStringContainsString("default-src 'none'", (string) $file->headers->get('Content-Security-Policy'));
    }

    public function test_a_video_can_be_played_from_any_place(): void
    {
        foreach (['mp4' => 'video/mp4', 'mov' => 'video/quicktime'] as $ending => $type) {
            $report = $this->reported($this->media('video', ending: $ending));
            $this->open("/reports/message/{$report->target_id}")->assertSee(__('admin.report.show_media.video'))->assertSee('preload="none"', false);
            $path = "/admin/report-media/{$report->id}";
            $this->signedIn()->get($path)->assertOk()->assertHeader('Accept-Ranges', 'bytes')->assertHeader('Content-Type', $type);
            $part = $this->signedIn()->get($path, ['Range' => 'bytes=2-5'])->assertStatus(206)
                ->assertHeader('Content-Range', 'bytes 2-5/10')->assertHeader('Content-Length', '4')->assertHeader('X-Content-Type-Options', 'nosniff');
            $this->assertSame('2345', $part->streamedContent());
            $this->assertSame('89', $this->signedIn()->get($path, ['Range' => 'bytes=-2'])->assertStatus(206)->streamedContent());
            $this->signedIn()->get($path, ['Range' => 'bytes=50-60'])->assertStatus(416);
        }
    }

    public function test_the_still_picture_of_a_video_is_shown_with_it_also_after_the_message_is_deleted(): void
    {
        $video = $this->media('video', ending: 'mp4');
        $video->update(['media_poster_path' => 'chat/still.jpg']);
        Storage::disk('local')->put('chat/still.jpg', 'still');
        $report = $this->reported($video);
        $this->decide("/reports/message/{$video->id}/delete_message")->assertSessionHas('done');
        $page = "/reports/message/{$video->id}";
        $html = (string) $this->open($page)->assertOk()->getContent();
        // Both in the part that is closed at first, and nothing that the browser loads before it is opened.
        $this->assertSame(1, preg_match('#<details class="media">(.*?)</details>#s', $html, $closed));
        $this->assertStringContainsString("/admin/report-media/{$report->id}\"", $closed[1]);
        $this->assertStringContainsString('preload="none"', $closed[1]);
        $this->assertStringContainsString(e(__('admin.report.still_hint')), $closed[1]);
        $this->assertMatchesRegularExpression("#<img src=\"[^\"]*/admin/report-media/{$report->id}/still\"[^>]* loading=\"lazy\">#", $closed[1]);
        $this->assertSame(1, substr_count($html, '/still"'));
        $this->assertStringNotContainsString('poster=', $html);
        $this->assertStringNotContainsString('chat/', $html);

        $file = $this->open("/report-media/{$report->id}/still")->assertOk()->assertHeader('Content-Type', 'image/jpeg')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertSame('still', $file->streamedContent());
        $this->assertStringContainsString('no-store', (string) $file->headers->get('Cache-Control'));
        $this->assertStringContainsString("default-src 'none'", (string) $file->headers->get('Content-Security-Policy'));

        // One of the two files is lost: the other can still be seen.
        Storage::disk('local')->delete($video->media_path);
        $this->open($page)->assertOk()->assertSee(__('admin.report.media_gone'))->assertSee("/admin/report-media/{$report->id}/still", false)->assertDontSee('<video', false);
        Report::query()->toBase()->update(['evidence' => 'not readable']);
        $this->open($page)->assertOk()->assertSee("/admin/report-media/{$report->id}/still", false);
    }

    public function test_a_photo_and_a_video_without_a_still_picture_show_none(): void
    {
        foreach (['photo' => 'jpg', 'video' => 'mp4'] as $kind => $ending) {
            $report = $this->reported($this->media($kind, ending: $ending));
            $this->open("/reports/message/{$report->target_id}")->assertOk()->assertSee(__("admin.report.show_media.{$kind}"))
                ->assertDontSee(__('admin.report.still_hint'))->assertDontSee('/still', false);
            $this->open("/report-media/{$report->id}")->assertOk();
            $this->open("/report-media/{$report->id}/still")->assertNotFound();
        }
    }

    /** @return array<string, array{string}> */
    public static function addresses(): array
    {
        return ['the file' => [''], 'the still picture' => ['/still']];
    }

    #[DataProvider('addresses')]
    public function test_nobody_else_gets_the_file(string $ending): void
    {
        $video = $this->media('video', ending: 'mp4');
        $video->update(['media_poster_path' => 'chat/still.jpg']);
        Storage::disk('local')->put('chat/still.jpg', 'still');
        $report = $this->reported($video);
        $path = "/admin/report-media/{$report->id}{$ending}";
        foreach ([$this->me, $this->ana] as $person) {
            $token = $person->createToken('app')->plainTextToken;
            $this->withToken($token)->get($path)->assertRedirect('/admin/sign-in');
            $this->app['auth']->forgetGuards();
            $this->withToken($token)->getJson($path)->assertRedirect('/admin/sign-in');
            $this->app['auth']->forgetGuards();
        }
        $this->withoutToken()->get($path)->assertRedirect('/admin/sign-in')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->get($path, ['Range' => 'bytes=0-1'])->assertRedirect('/admin/sign-in');
        // Signing in now leads to the list and not straight to the photo.
        $this->moderator();
        $this->post('/admin/sign-in', ['email' => 'mod@example.com', 'password' => self::PASSWORD])->assertRedirect('/admin/reports');
    }

    public function test_only_media_of_a_report_can_be_opened(): void
    {
        $photo = $this->media('photo');
        $text = $this->reported($this->message($this->group, $this->ana, 'Words'));
        foreach (['x', (string) Str::uuid(), $photo->id, $text->id, '..%2Fchat'] as $id) {
            $this->open("/report-media/{$id}")->assertNotFound();
            $this->open("/report-media/{$id}/still")->assertNotFound();
        }
        // A kind of file that the server never stores is not sent, whatever the row says.
        Storage::disk('local')->put('chat/page.html', '<script>alert(1)</script>');
        Report::query()->whereKey($text->id)->toBase()->update(['media_path' => 'chat/page.html']);
        $this->open("/report-media/{$text->id}")->assertNotFound();
    }

    public function test_a_page_survives_a_missing_file_and_unreadable_evidence(): void
    {
        $photo = $this->media('photo');
        $report = $this->reported($photo);
        Report::query()->toBase()->update(['evidence' => 'not readable']);
        $page = "/reports/message/{$photo->id}";
        $this->open($page)->assertOk()->assertSee(__('admin.report.evidence_unreadable'))->assertSee(__('admin.report.show_media.photo'));

        $other = $this->media('photo');
        $this->reported($other);
        Storage::disk('local')->delete([$photo->media_path, $other->media_path]);
        $this->open($page)->assertOk()->assertDontSee(__('admin.report.show_media.photo'));
        $this->open("/reports/message/{$other->id}")->assertOk()->assertSee(__('admin.report.media_gone'))->assertDontSee(__('admin.report.show_media.photo'));
        $this->open("/report-media/{$report->id}")->assertNotFound();
    }
}
