<?php

declare(strict_types=1);

namespace Tests\Feature\Admin;

use App\Domain\Concerts\Standing;
use App\Domain\Push\SendPush;
use App\Models\Concert;
use App\Models\ModerationAction;
use App\Models\Report;
use App\Models\User;
use App\Views\ConcertView;
use Illuminate\Support\Facades\Bus;
use Illuminate\Testing\TestResponse;

class ConcertPagesTest extends AdminTestCase
{
    private function fanConcert(array $fields = [], string $artist = 'Fan Band'): Concert
    {
        return $this->concert(['checked' => false, 'added_by' => User::factory()->create()->id, ...$fields], $artist);
    }

    /** As a moderator does it: from the concert page, through the page that asks for a reason. */
    private function press(Concert $concert, string $action, string $note = 'Checked it twice'): TestResponse
    {
        $page = $this->open("/concerts/{$concert->id}")->assertOk()->getContent();
        if (preg_match('~href="([^"]+/'.$action.'\?[^"]+)"~', $page, $link) !== 1) {
            return $this->decide("/concerts/{$concert->id}/{$action}", $note);
        }
        $form = $this->signedIn()->get(html_entity_decode($link[1]))->assertOk()->getContent();

        return $this->decide("/concerts/{$concert->id}/{$action}", $note, $this->hidden($form));
    }

    /** @return array<string, string> */
    private function hidden(string $form): array
    {
        preg_match_all('/name="(seen|shown)" value="([^"]+)"/', $form, $fields);

        return array_map(html_entity_decode(...), array_combine($fields[1], $fields[2]));
    }

    private function reportThrice(Concert $concert): void
    {
        User::factory()->count(3)->create()->each(fn (User $u) => $this->report($u, 'concert', $concert->id, 'fake'));
    }

    public function test_unchecked_concerts_are_listed_with_reported_ones_first(): void
    {
        $soon = $this->fanConcert(['starts_at' => now()->addDay(), 'ends_at' => now()->addDay()->addHour()], 'Soon');
        $over = $this->fanConcert(['starts_at' => now()->subDays(2), 'ends_at' => now()->subDay()], 'Over');
        $reported = $this->fanConcert([], 'Reported');
        $this->fanConcert(['removed_at' => now()], 'Removed');
        $official = $this->concert([], 'Official Ädele');
        $this->report(User::factory()->create(), 'concert', $reported->id, 'fake');
        $this->open('/concerts')->assertOk()->assertSeeInOrder([$reported->id, $soon->id, $over->id])
            ->assertDontSee($official->id)->assertDontSee('Removed');

        $this->open('/concerts?q=adele')->assertSee($official->id)->assertDontSee($soon->id);
        $this->open('/concerts?q=lisb')->assertSee($official->id)->assertSee($soon->id)->assertDontSee($over->id);
        $this->open('/concerts?q=%25')->assertDontSee($official->id);
        $this->open('/concerts?q[]=x')->assertOk();
        $this->open('/concerts?q=%FF')->assertOk();
    }

    public function test_the_page_shows_local_time_and_careful_links(): void
    {
        $concert = $this->concert(['starts_at' => '2027-07-01 19:00:00+00', 'ends_at' => '2027-07-01 22:00:00+00', 'official_url' => 'https://tickets.example.com/a?b=1&c="><script>'], venue: ['name' => '<i>Hall</i>']);
        $this->open("/concerts/{$concert->id}")->assertOk()->assertSee('Thursday 1 July 2027, 20:00')->assertSee('Europe/Lisbon')
            ->assertSee('tickets.example.com')->assertSee('https://www.openstreetmap.org/?mlat=38.7223', false)
            ->assertSee('rel="noopener noreferrer nofollow"', false)->assertDontSee('<script>', false)->assertDontSee('<i>', false);
        foreach (['javascript:alert(1)', 'https://example.com\@evil.example', 'http://127.0.0.1/x'] as $url) {
            $concert->update(['official_url' => $url]);
            $this->open("/concerts/{$concert->id}")->assertSee(__('admin.concert.link_bad'))->assertDontSee('href="'.e($url), false);
        }
    }

    public function test_confirming_checks_it_and_closes_its_reports(): void
    {
        $concert = $this->fanConcert();
        $this->reportThrice($concert);
        $this->assertSame('checking', Standing::closedReason($concert));
        $this->open("/reports/concert/{$concert->id}")->assertOk()->assertSee("/admin/concerts/{$concert->id}", false);
        $this->press($concert, 'confirm')->assertSessionHas('done');
        $this->assertTrue($concert->refresh()->checked);
        $this->assertNull(Standing::closedReason($concert));
        $this->assertSame(['closed'], Report::query()->distinct()->pluck('status')->all());
        $this->decide("/concerts/{$concert->id}/clear")->assertSessionHas('problem');
        $this->assertSame(['concert_confirm'], ModerationAction::query()->pluck('action')->all());
    }

    public function test_closed_reports_no_longer_count_and_new_ones_do(): void
    {
        $concert = $this->fanConcert();
        $this->reportThrice($concert);
        $this->press($concert, 'clear')->assertSessionHas('done');
        $this->assertFalse($concert->refresh()->checked);
        $this->assertNull(Standing::closedReason($concert));
        $this->report(User::factory()->create(), 'concert', $concert->id, 'fake');
        $this->assertNull(Standing::closedReason($concert));
        $this->reportThrice($concert);
        $this->assertSame('checking', Standing::closedReason($concert));
    }

    public function test_a_fake_concert_is_cancelled_for_everyone_with_a_plan(): void
    {
        config(['fanvoy.push.enabled' => true]);
        Bus::fake([SendPush::class]);
        $concert = $this->fanConcert();
        $fan = User::factory()->create();
        $this->plan($fan, $concert);
        $this->reportThrice($concert);
        $this->press($concert, 'remove')->assertSessionHas('done');
        $view = ConcertView::of($concert->refresh(), $fan->id);
        $this->assertSame(['cancelled', ['ok' => false, 'reason' => 'cancelled']], [$view['status'], $view['joinable']]);
        $this->assertSame(0, Report::query()->where('status', '<>', 'closed')->count());
        Bus::assertDispatchedTimes(SendPush::class, 1);
        $this->open("/concerts/{$concert->id}")->assertSee(__('admin.concert.nothing'));
    }

    public function test_an_official_concert_can_be_postponed_then_cancelled_and_nothing_else(): void
    {
        config(['fanvoy.push.enabled' => true]);
        Bus::fake([SendPush::class]);
        $concert = $this->concert();
        foreach (['confirm', 'remove', 'clear'] as $action) {
            $this->decide("/concerts/{$concert->id}/{$action}")->assertSessionHas('problem');
        }
        $this->open("/concerts/{$concert->id}/postpone")->assertOk()->assertSee('The Paper Comets');
        $this->assertSame('scheduled', $concert->refresh()->status);
        $this->decide("/concerts/{$concert->id}/postpone", '')->assertSessionHasErrors('note');
        $this->decide("/concerts/{$concert->id}/postpone")->assertSessionHas('done');
        $this->assertSame('postponed', $concert->refresh()->status);
        $this->decide("/concerts/{$concert->id}/cancel")->assertSessionHas('done');
        $this->assertSame('cancelled', $concert->refresh()->status);
        $this->decide("/concerts/{$concert->id}/postpone")->assertSessionHas('problem');
        $this->decide("/concerts/{$concert->id}/scheduled")->assertNotFound();
        Bus::assertDispatchedTimes(SendPush::class, 2);
        $past = $this->concert(['starts_at' => now()->subDays(2), 'ends_at' => now()->subDay()], 'Past');
        $this->decide("/concerts/{$past->id}/cancel")->assertSessionHas('problem');
    }

    /** @return array<string, mixed> */
    private function body(array $fields = []): array
    {
        return ['artist' => 'Fan Band', 'venue' => 'Harbor Hall', 'city' => 'Lisbon', 'country' => 'PT', 'pin' => ['latitude' => 38.7223, 'longitude' => -9.1393],
            'date' => now()->addDays(20)->format('Y-m-d'), 'time' => ['hour' => 20, 'minute' => 0], 'officialUrl' => 'https://fan-band.example.com/tour', ...$fields];
    }

    public function test_a_concert_that_changed_after_the_moderator_saw_it_is_not_decided(): void
    {
        $fan = User::factory()->create();
        $id = $this->api($fan, 'POST', '/concerts', $this->body())->assertOk()->json('concert.id');
        $changes = [
            ['officialUrl' => 'https://phish.example.com/pay'], ['venue' => 'Some alley'], ['city' => 'Porto'], ['artist' => 'Other Band'],
            ['pin' => ['latitude' => 38.7224, 'longitude' => -9.1393]], ['time' => ['hour' => 21, 'minute' => 0]],
        ];
        foreach (['confirm', 'clear', 'remove'] as $i => $action) {
            foreach ($changes as $change) {
                $this->api($fan, 'PUT', "/concerts/{$id}", $this->body())->assertOk();
                // One open report: enough to decide about, too few to lock the concert for the fan.
                Report::query()->update(['status' => 'closed']);
                $this->report(User::factory()->create(), 'concert', $id, 'other');
                preg_match('~href="([^"]+/'.$action.'\?[^"]+)"~', $this->open("/concerts/{$id}")->getContent(), $link);
                $url = html_entity_decode($link[1]);
                $form = $this->hidden($this->signedIn()->get($url)->assertOk()->getContent());
                $this->api($fan, 'PUT', "/concerts/{$id}", $this->body($change))->assertOk();
                $this->decide("/concerts/{$id}/{$action}", 'Checked it', $form)->assertSessionHas('problem', __('admin.confirm.changed'));
                // The page that asks for the reason does not open either, and leaving the hash out does not help.
                $this->signedIn()->get($url)->assertRedirect("/admin/concerts/{$id}");
                $this->decide("/concerts/{$id}/{$action}", 'Checked it')->assertSessionHas('problem', __('admin.confirm.changed'));
            }
        }
        $concert = Concert::query()->findOrFail($id);
        $this->assertSame([false, null, 0], [$concert->checked, $concert->removed_at, ModerationAction::query()->count()]);
        $this->press($concert, 'confirm')->assertSessionHas('done');
        $this->assertTrue($concert->refresh()->checked);
    }

    public function test_a_confirmed_fan_concert_can_be_reported_again_and_removed(): void
    {
        $fan = User::factory()->create();
        $concert = $this->fanConcert(['added_by' => $fan->id]);
        $this->plan(User::factory()->create(), $concert);
        $this->press($concert, 'confirm')->assertSessionHas('done');
        // Deleting the account must not make it look like one of Fanvoy's own.
        config(['fanvoy.account_deletion' => true]);
        $this->api($fan, 'DELETE', '/auth/account')->assertNoContent();
        $this->assertNull($concert->refresh()->added_by);
        $this->open('/concerts')->assertDontSee($concert->id);
        $this->travel(1)->minutes();
        $this->reportThrice($concert);
        $this->assertSame('checking', Standing::closedReason($concert));
        $this->open('/concerts')->assertSee($concert->id);

        $this->press($concert, 'confirm')->assertSessionHas('done');
        $this->assertNull(Standing::closedReason($concert->refresh()));
        $this->press($concert, 'remove')->assertSessionHas('done');
        $this->assertNotNull($concert->refresh()->removed_at);
    }

    public function test_reports_do_not_close_a_concert_that_fanvoy_added(): void
    {
        $concert = $this->concert();
        $this->reportThrice($concert);
        $this->assertNull(Standing::closedReason($concert));
        $this->open('/concerts')->assertDontSee($concert->id);
        $this->press($concert, 'remove')->assertSessionHas('problem');
    }
}
