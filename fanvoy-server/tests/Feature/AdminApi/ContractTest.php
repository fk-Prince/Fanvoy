<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Models\Report;
use Illuminate\Support\Str;
use Tests\Fixtures\TypeScriptTypes;

/** The website copies docs/admin-api.ts. Every answer must be exactly what it says. */
class ContractTest extends AdminApiTestCase
{
    use FillsDatabase;

    private TypeScriptTypes $types;

    protected function setUp(): void
    {
        parent::setUp();
        $this->types = new TypeScriptTypes(base_path('docs/admin-api.ts'));
        $this->fill();
    }

    public function test_every_get_answer_is_as_documented(): void
    {
        foreach ($this->addresses() as [$path, $type]) {
            $answer = $this->admins($this->owner, 'GET', $path)->assertOk();
            $this->assertSame([], $this->types->problems($answer->json(), $type), $path);
        }
    }

    public function test_the_other_answers_are_as_documented(): void
    {
        $signedIn = $this->admins(null, 'POST', '/sign-in', ['email' => 'owner@example.com', 'password' => self::PASSWORD])->assertOk()->json();
        $this->assertSame([], $this->types->problems($signedIn, 'SignedIn'));
        $invitation = $this->admins($this->owner, 'POST', '/invitations', ['email' => 'nia@example.com', 'role' => 'moderator'])->assertOk()->json();
        $this->assertSame([], $this->types->problems($invitation, 'NewInvitation'));
        $open = $this->admins(null, 'GET', "/invitations/{$invitation['code']}")->assertOk()->json();
        $this->assertSame([], $this->types->problems($open, 'OpenInvitation'));
        $error = $this->admins($this->owner, 'POST', '/invitations', ['email' => 'nonsense'])->json();
        $this->assertSame([], $this->types->problems($error, 'ApiError'));
        $accepted = $this->admins(null, 'POST', "/invitations/{$invitation['code']}/accept", ['name' => 'Nia', 'password' => self::PASSWORD])->assertOk()->json();
        $this->assertSame([], $this->types->problems($accepted, 'SignedIn'));
    }

    public function test_the_reader_of_the_types_finds_mistakes(): void
    {
        $me = ['id' => 'x', 'name' => 'y', 'email' => 'z', 'role' => 'owner'];
        $this->assertSame([], $this->types->problems($me, 'Me'));
        foreach ([[...$me, 'more' => 1], array_diff_key($me, ['id' => 1]), [...$me, 'role' => 'king'], [...$me, 'name' => null], []] as $wrong) {
            $this->assertNotSame([], $this->types->problems($wrong, 'Me'));
        }
        $this->assertNotSame([], $this->types->problems(['items' => [$me, ['id' => 'x']], 'page' => 1, 'pages' => 1, 'total' => 1], 'List<Me>'));
        $this->assertSame([], $this->types->problems('concert_clear', 'LoggedAction'));
        $this->assertNotSame([], $this->types->problems('concert_x', 'LoggedAction'));
    }

    public function test_a_reported_message_with_everything(): void
    {
        $report = Report::query()->where('target_id', $this->photo->id)->sole();
        $detail = $this->admins($this->moderator, 'GET', "/reports/message/{$this->photo->id}")->assertOk()->json();
        $this->assertSame(['message', 'Ana', 'received', ['review', 'close', 'delete_message']], [$detail['type'], $detail['name'], $detail['status'], $detail['actions']]);
        $this->assertSame([['id' => $this->ana->id, 'name' => 'Ana', 'isDeleted' => false, 'isSuspended' => false, 'action' => 'suspend', 'hasReports' => true]], $detail['people']);
        $one = $detail['reports']['items'][0];
        $this->assertSame([$report->id, 'scam', 'Wants money', $this->ana->id], [$one['id'], $one['reason'], $one['details'], $one['personId']]);
        $this->assertSame(['kind' => 'photo', 'hasFile' => true, 'hasStill' => false], $one['media']);
        $this->assertSame(['said just before', 'said just before', 'said just before', 'Reported words', '', 'said after', 'said after'], array_column($one['evidence']['messages'], 'text'));
        $this->assertSame([3], array_keys(array_filter(array_column($one['evidence']['messages'], 'isReported'))));
        $this->assertSame('Front row friends', $one['evidence']['groupName']);
        $this->assertSame($detail['reports']['items'][0]['createdAt'], $detail['seenAt']);

        $video = $this->admins($this->moderator, 'GET', "/reports/message/{$this->video->id}")->json('reports.items.0.media');
        $this->assertSame(['kind' => 'video', 'hasFile' => true, 'hasStill' => true], $video);
        // An age in a report about age, and only there.
        $this->assertSame(35, $this->admins($this->moderator, 'GET', "/reports/user/{$this->ana->id}")->json('reports.items.0.evidence.age'));
        $this->assertNull($this->admins($this->moderator, 'GET', "/reports/user/{$this->ben->id}")->json('reports.items.0.evidence.age'));
        $label = Report::query()->where('target_id', 'like', 'deleted-user-%')->sole()->target_id;
        $this->assertSame(['id' => $label, 'name' => $label, 'isDeleted' => true, 'isSuspended' => true, 'action' => null, 'hasReports' => true], $this->admins($this->moderator, 'GET', "/reports/user/{$label}")->json('people.0'));
        $this->assertTrue(Str::startsWith((string) $this->admins($this->moderator, 'GET', "/reports/user/{$this->ana->id}")->json('photo'), 'http'));
        // The server does not show photos of suspended people, so no address that leads nowhere.
        $this->ana->update(['suspended_at' => now()]);
        foreach (['reports/user', 'people'] as $page) {
            $this->assertNull($this->admins($this->moderator, 'GET', "/{$page}/{$this->ana->id}")->assertOk()->json('photo'));
        }
    }
}
