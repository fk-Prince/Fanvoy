<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Domain\Safety\Moderation;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Group;
use App\Models\User;
use App\Support\Iso;
use Illuminate\Console\Scheduling\Event;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ListsTest extends AdminApiTestCase
{
    use FillsDatabase;

    private Admin $me;

    protected function setUp(): void
    {
        parent::setUp();
        $this->me = $this->admin('owner', 'me@example.com');
    }

    private function get200(string $path): array
    {
        return $this->admins($this->me, 'GET', $path)->assertOk()->json();
    }

    /** @return list<?string> */
    private function names(string $path): array
    {
        return array_column($this->get200($path)['items'], 'name');
    }

    public function test_people_are_found_by_part_of_the_name_or_the_whole_address(): void
    {
        foreach (['Ana', '100%_Real', 'Mariana', 'back\\slash'] as $i => $name) {
            User::factory()->create(['display_name' => $name, 'email' => "person{$i}@example.com", 'created_at' => now()->subMinutes($i)]);
        }
        $this->assertSame(['Ana', 'Mariana'], $this->names('/people?q=aNa'));
        foreach (['%25' => ['100%_Real'], '_' => ['100%_Real'], '%5C' => ['back\\slash'], '%25%25' => [], '%20ana%20' => ['Ana', 'Mariana'], 'PERSON0%40example.com' => ['Ana'], 'person%25%40example.com' => [], 'example.com' => [], '%40example.com' => []] as $q => $names) {
            $this->assertSame($names, $this->names("/people?q={$q}"), (string) $q);
        }
    }

    public function test_bad_questions_are_refused(): void
    {
        foreach (['/people', '/groups', '/concerts'] as $path) {
            foreach (['q=%FF', 'q=a%00b', 'q[]=x'] as $wrong) {
                $this->assertInvalid(['q' => 'not_valid'], $this->admins($this->me, 'GET', "{$path}?{$wrong}"));
            }
            $this->assertInvalid(['q' => 'too_long'], $this->admins($this->me, 'GET', "{$path}?q=".str_repeat('x', 81)));
            $this->assertSame([], $this->names("{$path}?q=".str_repeat('%C3%A9', 80)));
        }
        foreach (['/people?status=x', '/groups?status[]=open', '/reports?status=all'] as $path) {
            $this->assertInvalid(['status' => 'not_valid'], $this->admins($this->me, 'GET', $path));
        }
        $this->assertInvalid(['filter' => 'not_valid'], $this->admins($this->me, 'GET', '/concerts?filter=x'));
        $this->assertInvalid(['admin' => 'not_valid', 'action' => 'not_valid'], $this->admins($this->me, 'GET', '/log?admin=x&action=x'));
        foreach (['/people', '/groups', '/concerts', '/reports', '/log', '/suspended', '/admins', '/invitations'] as $path) {
            foreach (['0', '-1', 'x', '1.5', '99999999999999999999', '01'] as $page) {
                $this->assertInvalid(['page' => 'not_valid'], $this->admins($this->me, 'GET', "{$path}?page={$page}"));
            }
            $this->assertInvalid(['page' => 'not_valid'], $this->admins($this->me, 'GET', "{$path}?page[]=1"));
        }
        $this->assertInvalid(['deleted' => 'not_valid'], $this->admins($this->me, 'GET', '/suspended?deleted=x'));
    }

    public function test_pages(): void
    {
        User::factory()->count(41)->create();
        $first = $this->get200('/people');
        $this->assertSame([20, 1, 3, 41], [count($first['items']), $first['page'], $first['pages'], $first['total']]);
        $ids = [...array_column($first['items'], 'id'), ...array_column($this->get200('/people?page=2')['items'], 'id'), ...array_column($this->get200('/people?page=3')['items'], 'id')];
        $this->assertCount(41, array_unique($ids));
        $this->assertSame([[], 1000000, 3], [$this->get200('/people?page=1000000')['items'], $this->get200('/people?page=1000000')['page'], $this->get200('/people?page=1000000')['pages']]);
    }

    public function test_the_status_of_people_and_what_they_hide(): void
    {
        $this->fill();
        $people = collect($this->get200('/people?status=all')['items'])->keyBy('name');
        $this->assertSame(['active', 'Lisbon', 1], [$people['Ana']['status'], $people['Ana']['city'], $people['Ana']['openReports']]);
        $this->assertSame(['suspended', null, null, 1], [$people['Ben']['status'], $people['Ben']['city'], $people['Ben']['country'], $people['Ben']['openReports']]);
        $this->assertNotNull($people['Mia']['lastActiveAt']);
        $this->assertNull($people['Ana']['lastActiveAt']);
        $this->assertSame(['Ben'], $this->names('/people?status=suspended'));
        $this->assertSame([null], $this->names('/people?status=unfinished'));
        $this->assertNotContains('Ben', $this->names('/people?status=active'));

        $ana = $this->get200("/people/{$this->ana->id}");
        $this->assertSame([$this->ana->email, ['password', 'google', 'apple'], 'Loud guitars', false], [$ana['email'], $ana['signInMethods'], $ana['bio'], $ana['verified']]);
        $this->assertSame(['groups' => 1, 'plans' => 2, 'messages' => 2], $ana['counts']);
        $this->assertSame(['Front row friends', 'The Paper Comets', 'organizer', 'member'], [$ana['groups'][0]['name'], $ana['groups'][0]['concert'], $ana['groups'][0]['role'], $ana['groups'][0]['membership']]);
        $this->assertSame(['Fan Band', 'The Paper Comets'], collect($ana['upcomingConcerts'])->pluck('name')->sort()->values()->all());
        $this->assertNull($this->get200("/people/{$this->ben->id}")['photo']);
        foreach (['x', (string) Str::uuid()] as $id) {
            $this->assertCode('not_found', $this->admins($this->me, 'GET', "/people/{$id}")->assertNotFound());
            $this->assertCode('not_found', $this->admins($this->me, 'GET', "/groups/{$id}")->assertNotFound());
        }
    }

    public function test_a_group_shows_people_and_numbers(): void
    {
        $this->fill();
        $group = $this->get200("/groups/{$this->group->id}");
        // Ben left with his suspension.
        $this->assertSame(['Ana' => 'organizer', 'Mia' => 'member'], collect($group['members'])->whereIn('name', ['Ana', 'Mia'])->pluck('role', 'name')->all());
        $this->assertSame(['member', 'member', 'member', 'requested', 'left'], array_column($group['members'], 'status'));
        $this->assertSame('Ana', $group['members'][0]['name']);
        $this->assertTrue($group['members'][4]['isSuspended']);
        $this->assertNotNull($group['members'][0]['joinedAt']);
        $this->assertNull($group['members'][3]['joinedAt']);
        $this->assertSame([3, ['messages' => 12, 'photos' => 2, 'videos' => 1, 'pins' => 1], 1], [$group['memberCount'], $group['counts'], $group['openReports']]);
        $this->assertSame(['group', 'message', 'message'], collect($group['reports'])->pluck('type')->sort()->values()->all());
        $this->assertSame(['Front row friends'], $this->names('/groups?q=ROW'));
        $this->assertSame([], $this->names('/groups?status=closed'));
        $this->assertSame(3, $this->get200('/groups')['items'][0]['members']);
    }

    public function test_concerts_by_filter(): void
    {
        $over = ['starts_at' => now()->subDays(2), 'ends_at' => now()->subDay()];
        $this->concert([], 'Official Ädele');
        $this->concert(['checked' => false], 'Unchecked');
        $this->concert($over, 'Over');
        $this->concert(['status' => 'cancelled'], 'Cancelled');
        $this->concert(['checked' => false, 'removed_at' => now()], 'Removed');
        $names = fn (string $path): array => collect($this->names($path))->sort()->values()->all();
        $this->assertSame(['Unchecked'], $names('/concerts'));
        $this->assertSame(['Official Ädele', 'Unchecked'], $names('/concerts?filter=upcoming'));
        $this->assertSame(['Over'], $names('/concerts?filter=past'));
        $this->assertSame(['Cancelled', 'Removed'], $names('/concerts?filter=cancelled'));
        $this->assertCount(5, $names('/concerts?filter=all'));
        $this->assertSame(['Official Ädele'], $names('/concerts?filter=all&q=adele'));
        $this->assertCount(5, $names('/concerts?filter=all&q=lisb'));
        $this->assertSame([], $names('/concerts?filter=all&q=%25'));
        $this->assertSame([], $names('/concerts?filter=waiting&q=adele'));
    }

    public function test_the_log_can_be_filtered(): void
    {
        $this->fill();
        $all = $this->get200('/log');
        $this->assertSame(4, $all['total']);
        $this->assertSame(['invite_admin', 'suspend', 'suspend', 'review'], array_column($all['items'], 'action'));
        $this->assertTrue($all['items'][3]['hasReports']);
        $this->assertCount(3, $all['admins']);
        $this->assertSame(1, $this->get200("/log?admin={$this->moderator->id}")['total']);
        $this->assertSame(2, $this->get200("/log?admin={$this->owner->id}&action=suspend")['total']);
        $this->assertSame(0, $this->get200("/log?admin={$this->moderator->id}&action=suspend")['total']);
    }

    public function test_the_overview_counts_and_follows_decisions(): void
    {
        $this->travelTo('2026-12-28 12:00:00');
        $this->fill();
        User::factory()->create(['created_at' => '2026-11-29 00:00:00+00']);
        User::factory()->create(['created_at' => '2026-11-28 23:59:59+00']);
        $o = $this->get200('/overview');
        $this->assertSame(['people' => 8, 'newPeople7d' => 6, 'activePeople7d' => 1, 'suspended' => 1, 'concertsUpcoming' => 2, 'concertsUnderReview' => 0, 'concertsUnchecked' => 1, 'groupsActive' => 1, 'messages7d' => 12], $o['counts']);
        $this->assertSame(8, $this->get200('/people')['total']);
        $this->assertSame(['received' => 7, 'reviewing' => 1, 'closed' => 0], array_slice($o['reports'], 0, 3));
        $this->assertSame([30, '2026-11-29', '2026-12-28'], [count($o['days']), $o['days'][0]['date'], $o['days'][29]['date']]);
        $this->assertSame([1, ['date' => '2026-12-28', 'newPeople' => 6, 'newGroups' => 1, 'messages' => 12, 'reports' => 8]], [$o['days'][0]['newPeople'], $o['days'][29]]);
        $this->assertCount(5, $o['latestReports']);

        // Kept for a minute, but a decision made here shows at once.
        User::factory()->create();
        $this->assertSame(8, $this->get200('/overview')['counts']['people']);
        $this->admins($this->me, 'POST', "/people/{$this->mia->id}/suspend", ['note' => 'Threats too'])->assertNoContent();
        $this->assertSame([9, 2], [$this->get200('/overview')['counts']['people'], $this->get200('/overview')['counts']['suspended']]);
        User::factory()->create();
        $this->travel(61)->seconds();
        $this->assertSame(10, $this->get200('/overview')['counts']['people']);
    }

    public function test_health_says_what_works(): void
    {
        $health = $this->get200('/health');
        $this->assertSame([true, false, ['waiting' => 0, 'failed' => 0], ['lastRunAt' => null, 'ok' => false], 'local'], [$health['database'], $health['live'], $health['queue'], $health['scheduler'], $health['storage']['mode']]);
        $this->freezeSecond();
        // As the scheduler calls it.
        collect(app(Schedule::class)->events())->sole(fn (Event $e): bool => $e->description === 'health:beat' && $e->expression === '* * * * *')->run($this->app);
        $this->assertFalse($this->get200('/health')['scheduler']['ok']);
        $this->travel(11)->seconds();
        $this->assertSame(['lastRunAt' => Iso::instant(now()->subSeconds(11)), 'ok' => true], $this->get200('/health')['scheduler']);
        DB::table('jobs')->insert(['queue' => 'default', 'payload' => '{}', 'attempts' => 0, 'available_at' => 0, 'created_at' => 0]);
        $this->travel(4)->minutes();
        $health = $this->get200('/health');
        $this->assertSame([false, 1], [$health['scheduler']['ok'], $health['queue']['waiting']]);
    }

    public function test_one_broken_part_does_not_break_the_page(): void
    {
        config(['queue.connections.database.table' => ['x'], 'queue.failed.table' => ['x'], 'broadcasting.default' => 'reverb', 'broadcasting.connections.reverb.options' => ['host' => '127.0.0.1', 'port' => 1], 'logging.channels' => 'nonsense']);
        $start = microtime(true);
        $health = $this->get200('/health');
        $this->assertLessThan(3, microtime(true) - $start);
        $this->assertSame([true, false, null, null], [$health['database'], $health['live'], $health['queue']['waiting'], $health['queue']['failed']]);
        Cache::flush();
        $this->get200('/overview');
    }

    public function test_live_updates_that_answer(): void
    {
        $server = stream_socket_server('tcp://127.0.0.1:0');
        $port = (int) Str::afterLast((string) stream_socket_get_name($server, false), ':');
        config(['broadcasting.default' => 'reverb', 'broadcasting.connections.reverb.options' => ['host' => '127.0.0.1', 'port' => $port]]);
        $this->assertTrue($this->get200('/health')['live']);
        fclose($server);
    }

    public function test_no_query_for_each_row(): void
    {
        $this->fill();
        $paths = array_merge(array_column($this->addresses(), 0), ['/log?action=suspend']);
        $count = function (string $path): int {
            Cache::flush();
            $this->tokenOf($this->me);
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->get200($path);
            DB::disableQueryLog();

            return count(DB::getQueryLog());
        };
        $before = array_combine($paths, array_map($count, $paths));

        // Much more of everything, on the same pages.
        $people = User::factory()->count(12)->create();
        foreach ($people as $i => $person) {
            $concert = $this->concert(['checked' => false, 'added_by' => $person->id], "Band {$i}");
            $group = $this->group($concert, $person, [$this->ana, $people[($i + 1) % 12]]);
            $message = $this->message($group, $person, "Words {$i}");
            $this->report($this->ana, 'message', $message->id);
            $this->report($this->ana, 'group', $group->id);
            $this->report($this->ana, 'user', $person->id);
            $this->report($this->ana, 'concert', $concert->id);
            foreach ([['message', $this->photo->id], ['group', $this->group->id], ['user', $this->ana->id], ['app', ''], ['concert', $this->fanConcert->id], ['user', $this->ben->id]] as [$type, $id]) {
                // As someone who may read the group.
                $this->membership($this->group, User::factory()->create(), 'left');
                $this->report($this->mia, $type, $id);
            }
            Moderation::review($this->owner, new ReportTarget('group', $group->id), 'Looking at it');
            Moderation::suspend($this->owner, $person, 'Sent threats');
        }
        $this->assertGreaterThan(12, Group::query()->count());
        foreach ($before as $path => $queries) {
            // A list that was empty before now also loads its artists, venues and so on: at most 4 queries, however many rows.
            $this->assertLessThanOrEqual($queries + 4, $count($path), $path);
            $this->assertLessThanOrEqual(35, $queries, $path);
        }
    }
}
