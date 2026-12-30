<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Domain\Accounts\AccountDeletion;
use App\Domain\Concerts\Standing;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Concert;
use App\Models\Message;
use App\Models\ModerationAction;
use App\Models\Report;
use App\Models\User;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

class DecisionsTest extends AdminApiTestCase
{
    private Admin $moderator;

    private User $me;

    private User $ana;

    private User $ben;

    protected function setUp(): void
    {
        parent::setUp();
        $this->moderator = $this->admin();
        [$this->me, $this->ana, $this->ben] = User::factory()->count(3)->create()->all();
    }

    private function show(string $path): array
    {
        return $this->admins($this->moderator, 'GET', $path)->assertOk()->json();
    }

    private function decide(string $path, array $body = []): TestResponse
    {
        return $this->admins($this->moderator, 'POST', $path, ['note' => 'Checked it twice', ...$body]);
    }

    public function test_reports_are_reviewed_and_closed_only_as_seen(): void
    {
        $path = "/reports/user/{$this->ana->id}";
        $this->report($this->me, 'user', $this->ana->id);
        $seen = $this->show($path)['seenAt'];
        $this->travel(1)->minutes();
        $this->report($this->ben, 'user', $this->ana->id, 'unsafe');

        $this->decide("{$path}/review", ['seenAt' => $seen])->assertNoContent();
        $this->assertCode('too_late', $this->decide("{$path}/review", ['seenAt' => $seen])->assertConflict());
        $this->decide("{$path}/close", ['seenAt' => $seen])->assertNoContent();
        $this->assertSame(['spam' => 'closed', 'unsafe' => 'reviewing'], Report::query()->orderBy('reason')->pluck('status', 'reason')->all());
        // What was seen is closed already.
        $this->assertCode('too_late', $this->decide("{$path}/close", ['seenAt' => $seen]));
        $page = $this->show($path);
        $this->assertSame(['reviewing', ['close'], ['close', 'review']], [$page['status'], $page['actions'], array_column($page['decisions'], 'action')]);
        $this->decide("{$path}/close", ['seenAt' => $page['seenAt']])->assertNoContent();
        $this->assertSame([], $this->show($path)['actions']);
        $this->assertNull($this->ana->refresh()->suspended_at);
        $this->assertSame([$this->moderator->id], ModerationAction::query()->distinct()->pluck('admin_id')->all());
    }

    public function test_every_action_needs_a_note_and_what_was_seen(): void
    {
        $concert = $this->concert(['checked' => false]);
        $this->report($this->me, 'user', $this->ana->id);
        $seen = $this->show("/reports/user/{$this->ana->id}")['seenAt'];
        $body = ['seenAt' => $seen, 'personId' => $this->ana->id, 'shown' => $this->show("/concerts/{$concert->id}")['shown']];
        $paths = ["/reports/user/{$this->ana->id}/review", "/reports/user/{$this->ana->id}/close", "/reports/user/{$this->ana->id}/suspend", "/concerts/{$concert->id}/confirm", "/people/{$this->ana->id}/suspend", "/people/{$this->ana->id}/lift", '/suspended/deleted/deleted-user-aaaaaaaaaaaa/lift'];
        foreach ($paths as $path) {
            foreach (['' => 'required', '  ' => 'required', 'ab' => 'too_short', "a\u{3000}" => 'too_short', "a\0bcd" => 'not_valid', str_repeat('é', 501) => 'too_long'] as $note => $problem) {
                $this->assertInvalid(['note' => $problem], $this->decide($path, [...$body, 'note' => $note]));
            }
        }
        foreach (['' => 'required', 'yesterday' => 'not_valid', '2026-12-28T09:30:00Z' => 'not_valid', '9999-99-99T09:30:00.000Z' => 'not_valid'] as $wrong => $problem) {
            $this->assertInvalid(['seenAt' => $problem], $this->decide("/reports/user/{$this->ana->id}/close", ['seenAt' => $wrong]));
        }
        $this->assertInvalid(['personId' => 'required'], $this->decide("/reports/user/{$this->ana->id}/suspend", ['seenAt' => $seen]));
        $this->assertInvalid(['shown' => 'required'], $this->decide("/concerts/{$concert->id}/confirm", ['seenAt' => $seen]));
        foreach (["/reports/user/{$this->ana->id}/explode", "/reports/user/{$this->ben->id}/close", "/concerts/{$concert->id}/explode", '/concerts/x/cancel', '/people/x/suspend', '/people/'.Str::uuid().'/suspend', '/suspended/deleted/x/lift'] as $path) {
            $this->assertCode('not_found', $this->decide($path, $body)->assertNotFound());
        }
        $this->assertSame([0, 0], [ModerationAction::query()->count(), User::query()->whereNotNull('suspended_at')->count()]);
        // A time that has not come yet closes nothing unseen.
        $this->decide("/reports/user/{$this->ana->id}/close", ['seenAt' => '2099-01-01T00:00:00.000Z', 'note' => str_repeat('é', 500)])->assertNoContent();
    }

    public function test_exactly_the_person_who_was_shown_is_suspended(): void
    {
        $group = $this->group($this->concert(), $this->ana, [$this->ben]);
        $this->report($this->me, 'group', $group->id, 'harassment');
        $path = "/reports/group/{$group->id}";
        $page = $this->show($path);
        $this->assertSame([$this->ana->id], array_column($page['people'], 'id'));
        $this->travel(1)->minutes();
        $group->update(['organizer_id' => $this->ben->id]);
        $this->report(User::factory()->create(), 'group', $group->id);

        // Someone who was never reported here, and nonsense.
        foreach ([$this->me->id, 'x', "a\0b"] as $other) {
            $this->assertCode('changed', $this->decide("{$path}/suspend", ['seenAt' => $page['seenAt'], 'personId' => $other])->assertConflict());
        }
        $this->assertCode('changed', $this->decide("{$path}/suspend_deleted", ['seenAt' => $page['seenAt'], 'personId' => $this->ana->id]));
        $this->assertSame(0, User::query()->whereNotNull('suspended_at')->count());
        $this->decide("{$path}/suspend", ['seenAt' => $page['seenAt'], 'personId' => $this->ana->id])->assertNoContent();
        $this->assertSame([$this->ana->id], User::query()->whereNotNull('suspended_at')->pluck('id')->all());
        $this->assertCode('too_late', $this->decide("{$path}/suspend", ['seenAt' => $page['seenAt'], 'personId' => $this->ana->id])->assertConflict());
        $reports = $this->show($path);
        $this->assertSame([$this->ben->id, $this->ana->id], array_column($reports['reports']['items'], 'personId'));
        $this->assertSame([[$this->ben->id, 'suspend'], [$this->ana->id, null]], array_map(fn (array $p): array => [$p['id'], $p['action']], $reports['people']));
    }

    public function test_someone_who_deletes_the_account_meanwhile(): void
    {
        config(['fanvoy.account_deletion' => true]);
        $group = $this->group($this->concert(), $this->ben, [$this->ana]);
        $message = $this->message($group, $this->ana, 'Pay me first');
        $this->report($this->me, 'user', $this->ana->id);
        $this->report($this->ben, 'message', $message->id, 'scam');
        $path = "/reports/message/{$message->id}";
        $seen = $this->show($path)['seenAt'];
        app(AccountDeletion::class)->delete($this->ana->id);
        $this->assertCode('changed', $this->decide("{$path}/suspend", ['seenAt' => $seen, 'personId' => $this->ana->id]));
        $label = ReportTarget::author(Report::query()->where('target_type', 'message')->sole());
        $this->assertSame(['suspend_deleted', true], [$this->show($path)['people'][0]['action'], $this->show($path)['people'][0]['isDeleted']]);
        $this->decide("{$path}/suspend_deleted", ['seenAt' => $seen, 'personId' => $label])->assertNoContent();

        $this->assertSame([$label], array_column($this->show('/suspended')['deleted']['items'], 'label'));
        $this->decide("/suspended/deleted/{$label}/lift")->assertNoContent();
        $this->assertSame([], $this->show('/suspended')['deleted']['items']);
        $this->assertCode('too_late', $this->decide("/suspended/deleted/{$label}/lift"));
    }

    public function test_suspending_and_lifting_on_the_page_of_a_person(): void
    {
        $this->ana->createToken('phone');
        $group = $this->group($this->concert(), $this->ana, [$this->ben]);
        $this->assertSame('suspend', $this->show("/people/{$this->ana->id}")['action']);
        $this->decide("/people/{$this->ana->id}/suspend")->assertNoContent();
        $this->assertNotNull($this->ana->refresh()->suspended_at);
        $this->assertSame(0, $this->ana->tokens()->count());
        $this->assertSame($this->ben->id, $group->refresh()->organizer_id);
        $this->assertCode('too_late', $this->decide("/people/{$this->ana->id}/suspend"));
        $page = $this->show("/people/{$this->ana->id}");
        $this->assertSame(['suspended', 'lift', 'Checked it twice', 'left'], [$page['status'], $page['action'], $page['decisions'][0]['note'], $page['groups'][0]['membership']]);
        $this->assertSame([$this->ana->id], array_column($this->show('/suspended')['people']['items'], 'id'));
        $this->decide("/people/{$this->ana->id}/lift")->assertNoContent();
        $this->assertCode('too_late', $this->decide("/people/{$this->ana->id}/lift"));
        $this->assertNull($this->ana->refresh()->suspended_at);
    }

    public function test_a_message_and_its_media(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('chat/a.mp4', '0123456789');
        Storage::disk('local')->put('chat/a.jpg', 'still');
        $group = $this->group($this->concert(), $this->ana, [$this->me]);
        $message = $this->message($group, $this->ana, 'Look', ['media_kind' => 'video', 'media_path' => 'chat/a.mp4', 'media_poster_path' => 'chat/a.jpg', 'media_width' => 40, 'media_height' => 30]);
        $this->report($this->me, 'message', $message->id);
        $path = "/reports/message/{$message->id}";
        $this->decide("{$path}/delete_message", ['seenAt' => $this->show($path)['seenAt']])->assertNoContent();
        $this->assertSame(0, Message::query()->count());
        $page = $this->show($path);
        $this->assertSame([['review', 'close'], null, $this->ana->id], [$page['actions'], $page['name'], $page['people'][0]['id']]);

        $id = $page['reports']['items'][0]['id'];
        $file = $this->admins($this->moderator, 'GET', "/report-media/{$id}")->assertOk()->assertHeader('Content-Type', 'video/mp4')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertSame('0123456789', $file->streamedContent());
        $this->assertStringContainsString('no-store', (string) $file->headers->get('Cache-Control'));
        $part = $this->admins($this->moderator, 'GET', "/report-media/{$id}", headers: ['Range' => 'bytes=2-5'])->assertStatus(206)->assertHeader('Content-Range', 'bytes 2-5/10');
        $this->assertSame('2345', $part->streamedContent());
        $this->assertSame('still', $this->admins($this->moderator, 'GET', "/report-media/{$id}/still")->assertHeader('Content-Type', 'image/jpeg')->streamedContent());
        $this->assertCode('not_signed_in', $this->admins(null, 'GET', "/report-media/{$id}"));
        Storage::disk('local')->delete('chat/a.mp4');
        $this->assertSame(['kind' => 'video', 'hasFile' => false, 'hasStill' => true], $this->show($path)['reports']['items'][0]['media']);
        $this->assertCode('not_found', $this->admins($this->moderator, 'GET', "/report-media/{$id}"));
        Report::query()->toBase()->update(['evidence' => 'not readable']);
        $one = $this->show($path)['reports']['items'][0];
        $this->assertSame([true, null, null], [$one['evidenceUnreadable'], $one['evidence'], $one['personId']]);
    }

    public function test_a_concert_is_decided_only_as_it_was_shown(): void
    {
        $concert = $this->concert(['checked' => false, 'added_by' => $this->ana->id], 'Fan Band');
        User::factory()->count(3)->create()->each(fn (User $u) => $this->report($u, 'concert', $concert->id, 'fake'));
        $path = "/concerts/{$concert->id}";
        $page = $this->show($path);
        $this->assertSame([true, 3, ['confirm', 'clear', 'remove', 'postpone', 'cancel']], [$page['isUnderReview'], $page['openReports'], $page['actions']]);
        $seen = ['seenAt' => $page['seenAt'], 'shown' => $page['shown']];
        $concert->update(['official_url' => 'https://phish.example.com/pay']);
        foreach (['confirm', 'clear', 'remove'] as $action) {
            $this->assertCode('changed', $this->decide("{$path}/{$action}", $seen)->assertConflict());
        }
        $this->travel(1)->minutes();
        $page = $this->show($path);
        $this->report($this->ben, 'concert', $concert->id, 'other');
        $this->decide("{$path}/confirm", ['seenAt' => $page['seenAt'], 'shown' => $page['shown']])->assertNoContent();
        $this->assertTrue($concert->refresh()->checked);
        $this->assertNull(Standing::closedReason($concert));
        // The one that came in after the page was opened is still there to read.
        $this->assertSame(['other'], Report::query()->where('status', '<>', 'closed')->pluck('reason')->all());
        $this->assertCode('too_late', $this->decide("{$path}/clear", ['seenAt' => $page['seenAt'], 'shown' => $page['shown']]));
        $this->decide("{$path}/cancel", ['seenAt' => $page['seenAt'], 'shown' => $page['shown']])->assertNoContent();
        $this->assertSame(['concert_cancel', 'concert_confirm'], array_column($this->show($path)['decisions'], 'action'));
    }

    public function test_a_concert_with_an_unusual_link_and_without_reports(): void
    {
        $concert = $this->concert(['official_url' => 'https://example.com\@evil.example']);
        $page = $this->show("/concerts/{$concert->id}");
        $this->assertSame([null, 'https://example.com\@evil.example', ['postpone', 'cancel']], [$page['officialUrl'], $page['officialUrlText'], $page['actions']]);
        $this->assertSame($concert->created_at->format('Y-m-d\TH:i:s.v\Z'), $page['seenAt']);
        $this->assertCode('not_found', $this->admins($this->moderator, 'GET', '/concerts/'.Str::uuid()));
        $this->assertSame(1, Concert::query()->count());
    }
}
