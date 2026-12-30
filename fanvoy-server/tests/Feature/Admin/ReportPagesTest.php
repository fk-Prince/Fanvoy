<?php

declare(strict_types=1);

namespace Tests\Feature\Admin;

use App\Domain\Safety\ReportTarget;
use App\Models\Membership;
use App\Models\Message;
use App\Models\ModerationAction;
use App\Models\PushToken;
use App\Models\Report;
use App\Models\User;
use Illuminate\Support\Str;

class ReportPagesTest extends AdminTestCase
{
    private User $me;

    private User $ana;

    private User $ben;

    protected function setUp(): void
    {
        parent::setUp();
        $this->me = User::factory()->create(['display_name' => 'Mia']);
        $this->ana = User::factory()->create(['display_name' => 'Ana <script>alert(1)</script>', 'bio' => '<img src=x onerror=alert(2)>']);
        $this->ben = User::factory()->create(['display_name' => 'Ben']);
    }

    public function test_the_queue_groups_reports_by_target_and_status(): void
    {
        $this->report($this->me, 'user', $this->ana->id);
        $this->report($this->me, 'user', $this->ana->id, 'scam');
        $this->report($this->ben, 'user', $this->ana->id, 'scam');
        $this->travel(1)->minutes();
        $this->report($this->me, 'app', '', 'other', 'The map is blank');
        $this->open('/reports')->assertOk()
            ->assertSeeInOrder(['New (2)', 'In review (0)', 'Closed (0)', '/admin/reports/app/all', "/admin/reports/user/{$this->ana->id}"], false)
            ->assertSee('Ana <script>')->assertSee('3 reports')->assertSee('from 2 different people')->assertSee(__('admin.reasons.scam'));

        $this->decide('/reports/app/all/review')->assertRedirect('/admin/reports/app/all');
        $this->open('/reports?status=reviewing')->assertSee('/admin/reports/app/all', false)->assertDontSee($this->ana->id);
        $this->open('/reports?status[]=x')->assertOk();
        $this->open('/reports/app/all')->assertSee('The map is blank');
    }

    public function test_what_people_wrote_is_escaped_everywhere(): void
    {
        $group = $this->group($this->concert(), $this->ana, [$this->me], ['name' => '<b>Group</b>']);
        $message = $this->message($group, $this->ana, '<script>alert(3)</script>');
        $this->report($this->me, 'message', $message->id, 'scam', '<script>alert(4)</script>');
        $this->report($this->me, 'user', $this->ana->id);
        $this->report($this->me, 'group', $group->id);
        $this->decide("/reports/message/{$message->id}/suspend", '<script>alert(5)</script>', ['person' => $this->ana->id]);
        $pages = ['/reports', "/reports/message/{$message->id}", "/reports/message/{$message->id}/close", "/reports/user/{$this->ana->id}",
            "/reports/group/{$group->id}", '/suspended', "/suspended/{$this->ana->id}/lift", '/log'];
        foreach ($pages as $page) {
            $html = $this->open($page)->assertOk()->getContent();
            $this->assertDoesNotMatchRegularExpression('/<script|<img src=x|<b>|<style|style=|onerror=(?!alert\(2\)&gt;)/', $html, $page);
        }
        $this->open("/reports/message/{$message->id}")->assertSee('<script>alert(3)</script>')->assertSee('<script>alert(4)</script>');
    }

    public function test_only_reported_things_can_be_opened(): void
    {
        $group = $this->group($this->concert(), $this->ana, [$this->me]);
        $message = $this->message($group, $this->ana, 'Private words');
        $paths = ["/reports/user/{$this->ana->id}", "/reports/group/{$group->id}", "/reports/message/{$message->id}", '/reports/user/x',
            '/reports/venue/x', '/reports/user/'.Str::uuid(), "/suspended/{$this->ana->id}/lift", '/concerts/x', '/concerts/'.Str::uuid()];
        foreach ($paths as $path) {
            $this->open($path)->assertNotFound();
        }
        foreach (["/reports/user/{$this->ana->id}/suspend", "/reports/message/{$message->id}/delete_message", "/suspended/{$this->ana->id}/lift"] as $path) {
            $this->decide($path)->assertNotFound();
        }
        $this->assertNull($this->ana->refresh()->suspended_at);
        $this->assertModelExists($message);
    }

    public function test_an_age_is_shown_for_a_report_about_age_and_never_a_birth_date(): void
    {
        $this->report($this->me, 'user', $this->ana->id);
        $page = "/reports/user/{$this->ana->id}";
        $this->open($page)->assertDontSee(__('admin.evidence.age'));
        $this->report($this->me, 'user', $this->ana->id, 'underage');
        $this->open($page)->assertSee(__('admin.evidence.age'))->assertSee('25')
            ->assertDontSee($this->ana->birth_date->format('Y-m-d'))->assertDontSee($this->ana->email);
    }

    public function test_every_action_needs_a_reason_and_is_logged(): void
    {
        $this->report($this->me, 'user', $this->ana->id);
        $path = "/reports/user/{$this->ana->id}";
        foreach (['review', 'close', 'suspend'] as $action) {
            foreach (['', '  ', 'ab', str_repeat('a', 501)] as $note) {
                $this->decide("{$path}/{$action}", $note, ['person' => $this->ana->id])->assertSessionHasErrors('note');
            }
        }
        $this->assertSame(0, ModerationAction::query()->count());
        $this->decide("{$path}/review", 'Looking at it')->assertSessionHas('done');
        $this->decide("{$path}/close", 'Nothing wrong here')->assertSessionHas('done');
        $this->decide("{$path}/close", 'Again')->assertSessionHas('problem');
        $this->decide("{$path}/explode")->assertNotFound();
        $this->assertSame('closed', Report::query()->value('status'));
        $this->assertSame(['review', 'close'], ModerationAction::query()->orderBy('created_at')->pluck('action')->all());
        $this->open('/log')->assertSeeInOrder(['Nothing wrong here', 'Mo Derator', 'Looking at it']);
        $this->open($path)->assertSee('Nothing wrong here');
    }

    public function test_a_report_that_came_in_later_is_not_closed_unseen(): void
    {
        $path = "/reports/user/{$this->ana->id}";
        $this->report($this->me, 'user', $this->ana->id);
        $this->travel(1)->minutes();
        preg_match('~href="([^"]+/close\?[^"]+)"~', $this->open($path)->getContent(), $link);
        $this->travel(1)->minutes();
        $this->report($this->ben, 'user', $this->ana->id, 'unsafe');
        $form = $this->signedIn()->get(html_entity_decode($link[1]))->assertOk()->getContent();
        preg_match('/name="seen" value="([^"]+)"/', $form, $seen);
        $this->decide("{$path}/close", fields: ['seen' => html_entity_decode($seen[1])])->assertSessionHas('done');
        $this->assertSame(['spam' => 'closed', 'unsafe' => 'received'], Report::query()->orderBy('reason')->pluck('status', 'reason')->all());
    }

    public function test_suspending_signs_out_and_ends_memberships(): void
    {
        $organized = $this->group($this->concert(), $this->ana, [$this->ben, $this->me]);
        $asked = $this->group($this->concert(), $this->ben);
        $this->membership($asked, $this->ana, 'requested');
        $token = $this->ana->createToken('phone')->plainTextToken;
        PushToken::query()->create(['user_id' => $this->ana->id, 'token' => 'ExponentPushToken[x]', 'platform' => 'ios']);
        $message = $this->message($organized, $this->ana, 'Pay me first');
        $this->report($this->me, 'message', $message->id, 'scam');

        $this->decide("/reports/message/{$message->id}/delete_message")->assertSessionHas('done');
        $this->assertSame(0, Message::query()->count());
        $this->open("/reports/message/{$message->id}")->assertOk()->assertSee('Pay me first');
        // The author can still be found after the message is gone.
        $this->decide("/reports/message/{$message->id}/suspend", fields: ['person' => $this->ana->id])->assertSessionHas('done');

        $this->assertNotNull($this->ana->refresh()->suspended_at);
        $this->assertSame(0, $this->ana->tokens()->count() + $this->ana->pushTokens()->count());
        $this->assertSame(['left'], $this->ana->hasMany(Membership::class)->distinct()->pluck('status')->all());
        $this->assertSame([$this->ben->id, 'forming'], [$organized->refresh()->organizer_id, $organized->status]);
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/v1/blocks')->assertStatus(401);

        $this->decide("/reports/message/{$message->id}/suspend", fields: ['person' => $this->ana->id])->assertSessionHas('problem');
        $this->withoutToken()->open('/suspended')->assertSee("/admin/suspended/{$this->ana->id}/lift", false);
        $this->decide("/suspended/{$this->ana->id}/lift")->assertSessionHas('done');
        $this->assertNull($this->ana->refresh()->suspended_at);
        $this->decide("/suspended/{$this->ana->id}/lift")->assertNotFound();
        $this->assertSame(['delete_message', 'suspend', 'lift'], ModerationAction::query()->orderBy('created_at')->pluck('action')->all());
    }

    public function test_a_page_survives_the_loss_of_its_person_and_of_the_key(): void
    {
        $this->report($this->me, 'user', $this->ana->id);
        Report::query()->toBase()->update(['evidence' => 'not readable']);
        $id = $this->ana->id;
        $this->ana->delete();
        $this->open("/reports/user/{$id}")->assertOk()->assertSee(__('admin.report.evidence_unreadable'))->assertSee(__('admin.gone'));
        $this->open('/reports')->assertOk()->assertSee(__('admin.gone'));
    }

    /** The path of the button that suspends this person, as it stands on the page. */
    private function suspendLink(string $page, string $personId): ?string
    {
        preg_match_all('~href="([^"]+/suspend(?:_deleted)?\?[^"]+)"~', $this->open($page)->assertOk()->getContent(), $links);

        return collect($links[1])->map(html_entity_decode(...))->first(fn (string $url): bool => str_contains($url, "person={$personId}"));
    }

    public function test_the_organizer_who_was_shown_is_suspended_after_the_role_was_handed_over(): void
    {
        $group = $this->group($this->concert(), $this->ana, [$this->ben]);
        $this->report($this->me, 'group', $group->id, 'harassment');
        $page = "/reports/group/{$group->id}";
        $url = $this->suspendLink($page, $this->ana->id);
        $form = $this->signedIn()->get($url)->assertOk()->assertSee('Ana')->assertDontSee('Ben')->getContent();
        $this->assertStringContainsString('name="person" value="'.$this->ana->id.'"', $form);

        $this->travel(1)->minutes();
        $this->api($this->ana, 'POST', "/groups/{$group->id}/organizer", ['userId' => $this->ben->id])->assertOk();
        $this->report(User::factory()->create(), 'group', $group->id);
        $this->app['auth']->forgetGuards();
        $this->withoutToken()->decide("{$page}/suspend", fields: ['person' => $this->ana->id])->assertSessionHas('done');
        $this->assertNotNull($this->ana->refresh()->suspended_at);
        $this->assertNull($this->ben->refresh()->suspended_at);
        $this->assertSame([$this->ana->id], ModerationAction::query()->pluck('target_id')->all());
    }

    public function test_each_group_report_names_its_own_organizer(): void
    {
        $this->ana->update(['display_name' => 'Ana']);
        $group = $this->group($this->concert(), $this->ana, [$this->ben, $this->me]);
        $page = "/reports/group/{$group->id}";
        $this->report($this->me, 'group', $group->id, 'harassment');
        $group->update(['organizer_id' => $this->ben->id]);
        $this->travel(1)->minutes();
        $this->report($this->me, 'group', $group->id);
        $this->ana->update(['display_name' => 'Anna Maria']);
        $this->open($page)->assertSeeInOrder([__('admin.evidence.organizer'), 'Ben', 'Suspend Ben', __('admin.evidence.organizer'), 'Ana', 'called Anna Maria now', 'Suspend Anna Maria']);

        // Whoever organizes it now but was never reported is not offered, and nothing happens without saying who is meant.
        $group->update(['organizer_id' => $this->me->id]);
        $this->assertNull($this->suspendLink($page, $this->me->id));
        foreach ([[], ['person' => $this->me->id], ['person' => 'x'], ['person' => ['x']]] as $fields) {
            $this->decide("{$page}/suspend", fields: $fields)->assertSessionHas('problem', __('admin.confirm.other_person'));
            $this->signedIn()->get("/admin{$page}/suspend?".http_build_query($fields))->assertRedirect("/admin{$page}");
        }
        $this->assertSame(0, User::query()->whereNotNull('suspended_at')->count());
        $this->decide("{$page}/suspend", fields: ['person' => $this->ana->id])->assertSessionHas('done');
        $this->open($page)->assertSee(__('admin.report.organizer_suspended'))->assertSee('Suspend Ben')->assertDontSee('Suspend Anna Maria');
    }

    public function test_someone_who_deletes_the_account_while_the_moderator_confirms(): void
    {
        $group = $this->group($this->concert(), $this->ana, [$this->ben]);
        $this->report($this->me, 'group', $group->id, 'scam');
        config(['fanvoy.account_deletion' => true]);
        $this->api($this->ana, 'DELETE', '/auth/account')->assertNoContent();
        $this->app['auth']->forgetGuards();
        $page = "/reports/group/{$group->id}";
        $this->withoutToken()->decide("{$page}/suspend", fields: ['person' => $this->ana->id])->assertSessionHas('problem', __('admin.confirm.other_person'));
        $label = ReportTarget::author(Report::query()->sole());
        $this->assertNotNull($this->suspendLink($page, $label));
        // The two ways to suspend cannot be mixed up.
        $this->decide("{$page}/suspend", fields: ['person' => $label])->assertSessionHas('problem');
        $this->decide("{$page}/suspend_deleted", fields: ['person' => $label])->assertSessionHas('done');
        $this->assertNull($this->ben->refresh()->suspended_at);
    }

    public function test_a_reason_that_is_not_text_is_refused(): void
    {
        [$by, $about] = User::factory()->count(2)->create();
        $this->report($by, 'user', $about->id);
        $this->decide("/reports/user/{$about->id}/review", "Looked \xFF at it")->assertSessionHasErrors('note');
    }
}
