<?php

declare(strict_types=1);

namespace Tests\Feature\Safety;

use App\Domain\Safety\Moderation;
use App\Domain\Safety\Reporting;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Message;
use App\Models\PushToken;
use App\Models\Report;
use App\Models\User;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/** The owner's rule: nothing suspends a person by itself, however many report them. Only a moderator does. */
class OnlyModeratorsSuspendTest extends TestCase
{
    private User $me;

    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        $this->me = User::factory()->create(['display_name' => 'Reported Rita']);
        $this->token = $this->me->createToken('Mine', ['method:password'], now()->addDays(90))->plainTextToken;
        PushToken::query()->create(['user_id' => $this->me->id, 'token' => 'ExponentPushToken[mine]', 'platform' => 'ios']);
    }

    private function runEveryJob(): void
    {
        $events = $this->app->make(Schedule::class)->events();
        $this->assertGreaterThanOrEqual(4, count($events));
        foreach ($events as $event) {
            $event->run($this->app);
            $this->assertContains($event->exitCode, [null, 0], (string) $event->description);
        }
    }

    public function test_many_reports_by_many_people_and_every_job_change_nothing_for_the_person(): void
    {
        $friends = User::factory()->count(5)->create()->all();
        $strangers = User::factory()->count(15)->create()->all();
        $concert = $this->concert(['added_by' => $this->me->id, 'checked' => false]);
        $group = $this->group($concert, $this->me, $friends);
        $messages = array_map(fn (int $i): Message => Message::query()->create([
            'id' => (string) Str::uuid(), 'group_id' => $group->id, 'sender_id' => $this->me->id, 'text' => "Message {$i}", 'sent_at' => now(),
        ]), [1, 2, 3]);

        $nothingHappened = function (string $when) use ($friends, $strangers, $group, $messages): void {
            $this->assertNull(DB::table('users')->where('id', $this->me->id)->value('suspended_at'), $when);
            $this->assertSame(0, DB::table('users')->whereNotNull('suspended_at')->count(), $when);
            $this->assertSame(1, $this->me->pushTokens()->count(), $when);
            $this->app['auth']->forgetGuards();
            $this->withToken($this->token)->getJson('/api/v1/auth/session')->assertOk()->assertJsonPath('userId', $this->me->id);
            $this->api($strangers[0], 'GET', "/users/{$this->me->id}")->assertOk()->assertJsonPath('displayName', 'Reported Rita');
            $seen = $this->api($friends[0], 'GET', "/groups/{$group->id}")->assertOk();
            $this->assertContains('Reported Rita', $seen->json('members.*.displayName'), $when);
            $chat = $this->api($friends[0], 'GET', "/groups/{$group->id}/messages")->assertOk();
            $this->assertSame(array_map(fn (Message $m): string => $m->id, $messages), $chat->json('*.id'), $when);
            $this->assertSame(['Reported Rita'], array_values(array_unique($chat->json('*.sender.displayName'))), $when);
            $this->assertSame(0, DB::table('suspension_fingerprints')->count(), $when);
        };
        $nothingHappened('before');

        $expected = 0;
        foreach ([...$friends, ...$strangers] as $i => $by) {
            $targets = [['user', $this->me->id], ['group', $group->id], ['concert', $concert->id]];
            if ($i < count($friends)) {
                $targets = [...$targets, ...array_map(fn (Message $m): array => ['message', $m->id], $messages)];
            }
            foreach ($targets as [$type, $id]) {
                $reason = Reporting::REASONS[$expected++ % count(Reporting::REASONS)];
                $this->api($by, 'POST', '/reports', ['targetType' => $type, 'targetId' => $id, 'reason' => $reason, 'details' => 'Bad'])->assertNoContent();
            }
        }
        $this->assertSame([75, 20], [$expected, Report::query()->distinct()->count('reporter_id')]);
        $this->assertSame($expected, Report::query()->count());
        $nothingHappened('after the reports');

        // Now, an hour later, and long after every limit and every wait.
        foreach ([0, 1, 24 * 25] as $hours) {
            $this->travel($hours)->hours();
            $this->runEveryJob();
            $nothingHappened("after the jobs, {$hours} hours on");
        }

        // A moderator who looks, or decides that nothing was wrong, does not suspend either.
        $admin = Admin::query()->create(['name' => 'Mo', 'email' => 'mo@example.com', 'password' => 'a long test password']);
        $about = new ReportTarget('user', $this->me->id);
        Moderation::review($admin, $about, 'Reading it');
        $nothingHappened('while a moderator reads');
        Moderation::close($admin, $about, 'Nothing wrong', now());
        $this->runEveryJob();
        $nothingHappened('after a moderator closed it');

        Moderation::suspend($admin, $this->me->refresh(), 'Sells fake tickets');
        $this->assertNotNull($this->me->refresh()->suspended_at);
        $this->app['auth']->forgetGuards();
        $this->assertCode('not_signed_in', $this->withToken($this->token)->getJson('/api/v1/auth/session'));
        $this->assertCode('not_found', $this->api($strangers[0], 'GET', "/users/{$this->me->id}"));
        $this->assertSame(0, $this->me->pushTokens()->count());
        $this->assertDatabaseHas('moderation_actions', ['admin_id' => $admin->id, 'action' => 'suspend', 'target_id' => $this->me->id, 'note' => 'Sells fake tickets']);
    }
}
