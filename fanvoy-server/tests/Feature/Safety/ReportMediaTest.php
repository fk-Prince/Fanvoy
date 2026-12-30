<?php

declare(strict_types=1);

namespace Tests\Feature\Safety;

use App\Domain\Accounts\Cleanup;
use App\Domain\Safety\DeletedPeople;
use App\Domain\Safety\Moderation;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Group;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Which file a report names, and until when. */
class ReportMediaTest extends TestCase
{
    private User $ana;

    private User $ben;

    private User $mia;

    private Group $group;

    protected function setUp(): void
    {
        parent::setUp();
        config(['fanvoy.account_deletion' => true]);
        Storage::fake('local');
        [$this->ana, $this->ben, $this->mia] = User::factory()->count(3)->create()->all();
        $this->group = $this->group($this->concert(), $this->ana, [$this->ben, $this->mia]);
    }

    private function say(User $who, string $text, ?string $kind = null, ?Carbon $at = null): Message
    {
        $media = $kind === null ? [] : [
            'media_kind' => $kind, 'media_path' => 'chat/'.Str::random(40).($kind === 'photo' ? '.jpg' : '.mp4'), 'media_width' => 40, 'media_height' => 30,
        ];
        if ($media !== []) {
            Storage::disk('local')->put($media['media_path'], 'bytes');
        }

        return Message::query()->create([
            'id' => (string) Str::uuid(), 'group_id' => $this->group->id, 'sender_id' => $who->id, 'text' => $text, 'sent_at' => $at ?? now(), ...$media,
        ]);
    }

    private function send(User $by, Message $message, string $details = ''): void
    {
        $this->api($by, 'POST', '/reports', ['targetType' => 'message', 'targetId' => $message->id, 'reason' => 'harassment', 'details' => $details])->assertNoContent();
    }

    public function test_the_report_names_the_file_and_the_kinds_around_it(): void
    {
        $this->say($this->ben, 'Look', 'video', now()->subMinutes(3));
        $photo = $this->say($this->ana, '', 'photo', now()->subMinutes(2));
        $this->say($this->ben, 'Stop it', null, now()->subMinute());
        $this->send($this->mia, $photo);

        $report = Report::query()->sole();
        $this->assertSame($photo->media_path, $report->media_path);
        $this->assertSame(['photo', ''], [$report->evidence['media'], $report->evidence['text']]);
        $this->assertSame(['video', 'photo', null], array_map(fn (array $line): ?string => $line['media'] ?? null, $report->evidence['messages']));
        // Without media the evidence looks as it always did.
        $this->assertArrayNotHasKey('media', $report->evidence['messages'][2]);
        $this->assertStringNotContainsString('chat/', json_encode($report->evidence));
        // No copy was made.
        $this->assertCount(2, Storage::disk('local')->allFiles());
    }

    public function test_the_still_picture_of_a_video_stays_as_long_as_the_video(): void
    {
        $disk = Storage::disk('local');
        $video = $this->say($this->ana, '', 'video');
        $video->update(['media_poster_path' => 'chat/still.jpg']);
        $disk->put('chat/still.jpg', 'bytes');
        $plain = $this->say($this->ana, '', 'video');
        $this->send($this->mia, $video);
        $this->send($this->mia, $plain);
        $report = Report::query()->where('target_id', $video->id)->sole();
        $this->assertSame([$video->media_path, 'chat/still.jpg'], [$report->media_path, $report->media_poster_path]);
        $this->assertNull(Report::query()->where('target_id', $plain->id)->sole()->media_poster_path);
        $this->assertStringNotContainsString('chat/', json_encode($report->evidence));

        $kept = [$video->media_path, 'chat/still.jpg', $plain->media_path];
        $this->api($this->ana, 'DELETE', '/auth/account')->assertNoContent();
        $this->assertSame(0, Message::query()->count());
        $this->travel(59)->days();
        DeletedPeople::erase();
        app(Cleanup::class)->run();
        $this->assertEqualsCanonicalizing($kept, $disk->files('chat'));

        $this->travel(1)->days();
        DeletedPeople::erase();
        $this->assertSame([null, null], [$report->refresh()->media_path, $report->media_poster_path]);
        app(Cleanup::class)->run();
        $this->assertSame([], $disk->files('chat'));
    }

    public function test_a_report_about_a_text_names_no_file(): void
    {
        $this->say($this->ana, '', 'photo', now()->subMinute());
        $this->send($this->mia, $this->say($this->ana, 'Only words'));
        $report = Report::query()->sole();
        $this->assertNull($report->media_path);
        $this->assertArrayNotHasKey('media', $report->evidence);
    }

    public function test_only_media_that_the_reporter_could_see_can_be_reported(): void
    {
        [$left, $stranger] = User::factory()->count(2)->create();
        $membership = $this->membership($this->group, $left, 'member', now()->subHours(3));
        $membership->moveTo('left', now()->subHour());
        $membership->save();
        $old = $this->say($this->ana, '', 'video', now()->subHours(2));
        $new = $this->say($this->ana, '', 'photo');
        $this->send($left, $new);
        $this->send($stranger, $old);
        $this->assertSame(0, Report::query()->count());

        $this->send($left, $old);
        $report = Report::query()->sole();
        $this->assertSame($old->media_path, $report->media_path);
        // Not even that there was a photo after they left.
        $this->assertCount(1, $report->evidence['messages']);

        // Someone who blocked the sender first can still report.
        $this->block($this->mia, $this->ana);
        $this->send($this->mia, $new);
        $this->assertSame(1, Report::query()->where('media_path', $new->media_path)->count());
    }

    public function test_a_moderator_who_deletes_the_message_leaves_the_file_to_the_report(): void
    {
        $photo = $this->say($this->ana, 'Mine', 'photo');
        $this->send($this->mia, $photo);
        $admin = Admin::query()->create(['name' => 'Mo', 'email' => 'mo@example.com', 'password' => 'a long test password']);
        Moderation::deleteMessage($admin, new ReportTarget('message', $photo->id), 'Not all right');
        $this->assertModelMissing($photo);
        $this->assertSame($photo->media_path, Report::query()->sole()->media_path);
        Storage::disk('local')->assertExists($photo->media_path);
    }

    public function test_the_file_is_let_go_together_with_the_words_of_its_author(): void
    {
        $context = $this->say($this->mia, 'Mia photo', 'photo', now()->subMinutes(3));
        $video = $this->say($this->ana, 'Ana video', 'video', now()->subMinutes(2));
        $other = $this->say($this->ben, 'Ben photo', 'photo', now()->subMinute());
        $this->send($this->mia, $video, 'about Ana');
        $this->send($this->mia, $other, 'about Ben');
        $this->api($this->ana, 'DELETE', '/auth/account')->assertNoContent();
        $this->assertModelMissing($video);

        $this->travel(59)->days();
        DeletedPeople::erase();
        [$ana, $ben] = [Report::query()->where('details', 'about Ana')->sole(), Report::query()->where('details', 'about Ben')->sole()];
        $this->assertSame([$video->media_path, 'video'], [$ana->media_path, $ana->evidence['media']]);

        $this->travel(1)->days();
        DeletedPeople::erase();
        $this->assertNull($ana->refresh()->media_path);
        $this->assertArrayNotHasKey('media', $ana->evidence);
        $this->assertSame(['photo', null, 'photo'], array_map(fn (array $line): ?string => $line['media'] ?? null, $ana->evidence['messages']));
        // Ana only wrote near this one. It is still Ben's photo.
        $this->assertSame([$other->media_path, 'photo'], [$ben->refresh()->media_path, $ben->evidence['media']]);
        $this->assertNotNull($context->media_path);
    }

    public function test_the_file_stays_when_only_the_reporter_is_gone(): void
    {
        $photo = $this->say($this->ana, '', 'photo');
        $this->send($this->mia, $photo, 'Mia details');
        $this->api($this->mia, 'DELETE', '/auth/account')->assertNoContent();
        $this->travel(60)->days();
        DeletedPeople::erase();
        $report = Report::query()->sole();
        $this->assertSame(['', $photo->media_path], [$report->details, $report->media_path]);
    }

    public function test_evidence_that_cannot_be_read_does_not_keep_a_file_for_ever(): void
    {
        $photo = $this->say($this->ana, '', 'photo');
        $this->send($this->mia, $photo);
        Report::query()->toBase()->update(['evidence' => 'not readable', 'media_poster_path' => 'chat/still.jpg']);
        $this->api($this->ana, 'DELETE', '/auth/account')->assertNoContent();
        $this->assertSame($photo->media_path, Report::query()->value('media_path'));
        $this->travel(60)->days();
        DeletedPeople::erase();
        $this->assertSame([null, null, null], array_values((array) DB::table('reports')->first(['evidence', 'media_path', 'media_poster_path'])));
    }

    public function test_a_message_deleted_while_it_is_reported_brings_no_file_back(): void
    {
        $photo = $this->say($this->ana, '', 'photo');
        $deleted = false;
        // The last moment before the report holds on to the message.
        DB::listen(function (QueryExecuted $query) use ($photo, &$deleted): void {
            if (! $deleted && str_contains($query->sql, '"users"') && str_ends_with($query->sql, 'for share')) {
                $deleted = true;
                DB::table('messages')->where('id', $photo->id)->delete();
            }
        });
        $this->send($this->mia, $photo);
        $this->assertTrue($deleted);
        $this->assertSame(0, Report::query()->count());
    }
}
