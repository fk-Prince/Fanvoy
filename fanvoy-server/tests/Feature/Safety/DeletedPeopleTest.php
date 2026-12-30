<?php

declare(strict_types=1);

namespace Tests\Feature\Safety;

use App\Domain\Safety\DeletedPeople;
use App\Models\Admin;
use App\Models\Group;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/** What reports keep about a deleted account, and for how long. */
class DeletedPeopleTest extends TestCase
{
    private User $ana;

    private User $ben;

    private User $mia;

    private Group $group;

    protected function setUp(): void
    {
        parent::setUp();
        config(['fanvoy.account_deletion' => true]);
        [$this->ana, $this->ben, $this->mia] = collect(['Ana', 'Ben', 'Mia'])
            ->map(fn (string $name): User => User::factory()->create(['display_name' => "{$name} Name", 'bio' => "{$name} bio"]))->all();
        $this->group = $this->group($this->concert(), $this->ana, [$this->ben, $this->mia], ['name' => 'Ana group']);
    }

    private function say(User $who, string $text, int $minutesAgo): Message
    {
        return Message::query()->create(['id' => (string) Str::uuid(), 'group_id' => $this->group->id, 'sender_id' => $who->id, 'text' => $text, 'sent_at' => now()->subMinutes($minutesAgo)]);
    }

    private function report(User $by, string $type, string $id, string $details, string $reason = 'scam'): Report
    {
        $this->api($by, 'POST', '/reports', ['targetType' => $type, 'targetId' => $id, 'reason' => $reason, 'details' => $details])->assertNoContent();

        return Report::query()->where('details', $details)->sole();
    }

    private function deleteAccount(User $user): void
    {
        $this->api($user, 'DELETE', '/auth/account')->assertNoContent();
    }

    /** Everything stored about reports, readable. */
    private function stored(): string
    {
        return json_encode([Report::query()->get()->map(fn (Report $r): array => [...$r->getAttributes(), 'evidence' => $r->evidence]), DB::table('report_people')->get()]);
    }

    public function test_the_name_and_id_go_at_once_from_every_report(): void
    {
        $this->say($this->ana, 'Ana context', 9);
        $bens = $this->say($this->ben, 'Ben message', 8);
        $anas = $this->say($this->ana, 'Ana message', 7);
        $this->report($this->mia, 'user', $this->ana->id, 'one');
        $this->report($this->mia, 'group', $this->group->id, 'two');
        $this->report($this->mia, 'message', $anas->id, 'three');
        $about = $this->report($this->mia, 'message', $bens->id, 'four');
        $this->report($this->ana, 'user', $this->ben->id, 'Ana details');
        $this->deleteAccount($this->ana);

        $stored = $this->stored();
        $this->assertStringNotContainsString($this->ana->id, $stored);
        $this->assertStringNotContainsString('Ana Name', $stored);
        // The words themselves stay for now.
        foreach (['Ana bio', 'Ana group', 'Ana context', 'Ana message', 'Ana details', 'Ben Name'] as $kept) {
            $this->assertStringContainsString($kept, $stored);
        }
        $lines = $about->refresh()->evidence['messages'];
        $this->assertSame(['Deleted account', 'Ben Name', 'Deleted account'], array_column($lines, 'from'));
        $this->assertSame($lines[0]['authorId'], $lines[2]['authorId']);
    }

    public function test_the_words_stay_until_day_59_and_are_gone_on_day_60(): void
    {
        $this->assertSame(60, config('fanvoy.safety.keep_deleted_text_days'));
        $this->say($this->ana, 'Ana context', 9);
        $bens = $this->say($this->ben, 'Ben message', 8);
        $anas = $this->say($this->ana, 'Ana message', 7);
        $this->say($this->mia, 'Mia context', 6);
        $profile = $this->report($this->mia, 'user', $this->ana->id, 'Mia details one', 'underage');
        $group = $this->report($this->mia, 'group', $this->group->id, 'Mia details two');
        $message = $this->report($this->mia, 'message', $anas->id, 'Mia details three', 'underage');
        $other = $this->report($this->mia, 'message', $bens->id, 'Mia details four');
        $by = $this->report($this->ana, 'user', $this->ben->id, 'Ana details');
        $message->update(['status' => 'closed']);
        $before = Report::query()->orderBy('id')->toBase()->get(['id', 'reason', 'status', 'created_at', 'updated_at'])->all();
        $this->travel(1)->hours();
        $this->deleteAccount($this->ana);

        $stored = $this->stored();
        $this->travel(59)->days();
        DeletedPeople::erase();
        $this->assertSame($stored, $this->stored());

        $this->travel(1)->days();
        DeletedPeople::erase();
        $after = $this->stored();
        foreach (['Ana bio', 'Ana group', 'Ana context', 'Ana message', 'Ana details', '"age"'] as $gone) {
            $this->assertStringNotContainsString($gone, $after);
        }
        foreach (['Ben bio', 'Ben message', 'Mia context', 'Mia details one', 'Mia details two', 'Mia details three', 'Mia details four'] as $kept) {
            $this->assertStringContainsString($kept, $after);
        }
        $this->assertSame(['', 'Ben message', '', 'Mia context'], array_column($other->refresh()->evidence['messages'], 'text'));
        $this->assertSame('', $by->refresh()->details);
        // The bare reports are as they were, dates included.
        $this->assertEquals($before, Report::query()->orderBy('id')->toBase()->get(['id', 'reason', 'status', 'created_at', 'updated_at'])->all());
        $this->assertStringStartsWith('deleted-user-', $profile->refresh()->target_id);

        DeletedPeople::erase();
        $this->assertSame($after, $this->stored());

        $admin = Admin::query()->create(['name' => 'A', 'email' => 'a@example.com', 'password' => 'long enough one']);
        foreach ([$profile, $group, $message, $other, $by] as $report) {
            $this->actingAs($admin, 'admin')->get("/admin/reports/{$report->refresh()->target_type}/{$report->target_id}")->assertOk()
                ->assertSee('rased')->assertDontSee(__('admin.report.erased_on'));
        }
    }

    public function test_two_people_leaving_at_different_times_are_erased_separately_and_late_runs_catch_up(): void
    {
        $this->say($this->ana, 'Ana message', 9);
        $bens = $this->say($this->ben, 'Ben message', 8);
        $report = $this->report($this->mia, 'message', $bens->id, 'Mia details');
        $this->deleteAccount($this->ana);
        $this->travel(10)->days();
        $this->deleteAccount($this->ben);
        $this->travel(55)->days();
        DeletedPeople::erase();
        $this->assertSame(['', 'Ben message'], array_column($report->refresh()->evidence['messages'], 'text'));
        $this->assertSame('Ben message', $report->evidence['text']);
        // The server was off for months.
        $this->travel(200)->days();
        DeletedPeople::erase();
        $this->assertStringNotContainsString('Ben message', $this->stored());
        $this->assertSame('Mia details', $report->refresh()->details);
        $this->assertSame(1, DB::table('report_people')->count());
    }

    public function test_the_words_of_a_fan_about_their_concert_go_too(): void
    {
        $concert = $this->concert(['added_by' => $this->ana->id, 'checked' => false, 'official_url' => 'https://ana.example.com/x']);
        $this->plan($this->mia, $concert);
        $report = $this->report($this->mia, 'concert', $concert->id, 'Mia details', 'fake');
        $this->deleteAccount($this->ana);
        $this->assertSame('https://ana.example.com/x', $report->refresh()->evidence['link']);
        $this->travel(60)->days();
        DeletedPeople::erase();
        $this->assertStringNotContainsString('ana.example.com', $this->stored());
    }

    public function test_evidence_that_cannot_be_read_does_not_stop_a_deletion_or_the_cleanup(): void
    {
        $broken = $this->report($this->mia, 'user', $this->ana->id, 'broken');
        $fine = $this->report($this->mia, 'group', $this->group->id, 'fine');
        Report::query()->whereKey($broken->id)->toBase()->update(['evidence' => 'not readable']);
        $this->deleteAccount($this->ana);
        $this->travel(60)->days();
        DeletedPeople::erase();
        $this->assertNull(DB::table('reports')->where('id', $broken->id)->value('evidence'));
        $this->assertArrayNotHasKey('groupName', $fine->refresh()->evidence);
    }

    public function test_moderators_see_when_the_text_goes(): void
    {
        $this->travelTo('2027-01-01 12:00:00');
        $this->report($this->mia, 'user', $this->ana->id, 'about');
        $this->deleteAccount($this->ana);
        $admin = Admin::query()->create(['name' => 'A', 'email' => 'a@example.com', 'password' => 'long enough one']);
        $id = Report::query()->sole()->target_id;
        foreach (['/admin/reports', "/admin/reports/user/{$id}"] as $page) {
            $this->actingAs($admin, 'admin')->get($page)->assertOk()->assertSee('2 Mar 2027, 12:00 UTC')->assertDontSee('Ana Name');
        }
    }

    public function test_it_runs_every_hour(): void
    {
        $job = collect($this->app->make(Schedule::class)->events())->first(fn ($e): bool => $e->description === 'safety:erase-deleted-text');
        $this->assertSame('0 * * * *', $job?->expression);
    }
}
