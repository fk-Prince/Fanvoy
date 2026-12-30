<?php

declare(strict_types=1);

namespace Tests\Feature\Safety;

use App\Domain\Concerts\Standing;
use App\Models\Group;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class ReportTest extends TestCase
{
    private User $me;

    private User $ana;

    protected function setUp(): void
    {
        parent::setUp();
        [$this->me, $this->ana] = User::factory()->count(2)->create(['bio' => 'I queue <b>early</b>']);
    }

    private function send(?User $as, string $type, string $id, array $fields = []): TestResponse
    {
        return $this->api($as, 'POST', '/reports', [
            'targetType' => $type, 'targetId' => $id, 'reason' => 'spam', 'details' => ' Same text again and again ', ...$fields,
        ]);
    }

    private function message(Group $group, User $sender, string $text = 'Buy my tickets', ?Carbon $at = null): Message
    {
        return Message::query()->create([
            'id' => (string) Str::uuid(), 'group_id' => $group->id, 'sender_id' => $sender->id, 'text' => $text, 'sent_at' => $at ?? now(),
        ]);
    }

    public function test_every_kind_of_target_can_be_reported(): void
    {
        $group = $this->group($this->concert(), $this->ana, [$this->me]);
        $message = $this->message($group, $this->ana);
        $targets = ['user' => $this->ana->id, 'group' => $group->id, 'message' => $message->id, 'concert' => $group->concert_id, 'app' => ''];
        foreach ($targets as $type => $id) {
            $this->send($this->me, $type, $id)->assertNoContent();
        }
        $saved = Report::query()->get();
        $this->assertEqualsCanonicalizing(array_keys($targets), $saved->pluck('target_type')->all());
        foreach ($saved as $report) {
            $this->assertSame($targets[$report->target_type], $report->target_id);
            $this->assertSame([$this->me->id, 'received', 'Same text again and again'], [$report->reporter_id, $report->status, $report->details]);
        }
    }

    public function test_unknown_targets_and_bad_input_are_refused(): void
    {
        foreach (['user', 'group', 'message', 'concert'] as $type) {
            foreach (['nothing', '', ...($type === 'concert' ? [(string) Str::uuid()] : [])] as $id) {
                $this->assertCode('not_found', $this->send($this->me, $type, $id)->assertStatus(404));
            }
        }

        $bad = [
            ['details' => str_repeat('a', 1001)], ['details' => ['x']], ['details' => "a\0b"], ['reason' => 'boring'], ['reason' => null],
            ['targetType' => 'venue'], ['targetId' => ['x']], ['targetId' => 5],
        ];
        foreach ($bad as $fields) {
            $this->assertCode('invalid', $this->send($this->ana, 'user', $this->me->id, $fields)->assertStatus(422));
        }
        $this->assertCode('invalid', $this->api($this->me, 'POST', '/reports', ['targetType' => 'app', 'targetId' => '', 'reason' => 'other']));
        $this->assertSame(0, Report::query()->count());
    }

    public function test_the_answer_does_not_tell_whether_something_hidden_exists(): void
    {
        $group = $this->group($this->concert(), $this->ana);
        $message = $this->message($group, $this->ana);
        $this->block($this->ana, $this->me);
        $suspended = User::factory()->create(['suspended_at' => now()]);
        foreach ([['user', $this->ana->id], ['user', $suspended->id], ['group', $group->id], ['message', $message->id]] as [$type, $id]) {
            $hidden = $this->send($this->me, $type, $id)->assertNoContent();
            $unknown = $this->send($this->me, $type, (string) Str::uuid())->assertNoContent();
            $this->assertSame($hidden->getContent(), $unknown->getContent());
        }
        // The people and the group are real, so those reports count. The message was never readable, and the rest is nothing.
        $this->assertEqualsCanonicalizing([$this->ana->id, $suspended->id, $group->id], Report::query()->pluck('target_id')->all());
    }

    public function test_the_longest_details_and_empty_ones_are_fine(): void
    {
        $this->send($this->me, 'app', '', ['details' => str_repeat('é', 1000)])->assertNoContent();
        $this->send($this->me, 'app', '', ['details' => ''])->assertNoContent();
        $this->assertSame(2, Report::query()->count());
    }

    public function test_a_block_in_either_direction_does_not_stop_a_report(): void
    {
        $group = $this->group($this->concert(), $this->ana, [$this->me]);
        $message = $this->message($group, $this->ana, at: now()->subMinute());
        $this->api($this->me, 'PUT', "/blocks/{$this->ana->id}")->assertNoContent();
        $this->block($this->ana, $this->me);
        $this->send($this->me, 'user', $this->ana->id)->assertNoContent();
        $this->send($this->me, 'group', $group->id)->assertNoContent();
        $this->send($this->me, 'message', $message->id)->assertNoContent();
    }

    public function test_a_message_can_only_be_reported_by_someone_who_could_read_it(): void
    {
        [$left, $asked, $stranger] = User::factory()->count(3)->create();
        $group = $this->group($this->concert(), $this->ana, [$this->me]);
        $membership = $this->membership($group, $left, 'member', now()->subHours(3));
        $membership->moveTo('left', now()->subHour());
        $membership->save();
        $this->membership($group, $asked, 'requested');
        $old = $this->message($group, $this->ana, 'Before', now()->subHours(2));
        $new = $this->message($group, $this->ana, 'After', now());

        $this->send($left, 'message', $old->id)->assertNoContent();
        foreach ([[$left, $new], [$asked, $old], [$stranger, $old]] as [$who, $message]) {
            $this->send($who, 'message', $message->id)->assertNoContent();
        }
        $texts = array_column(Report::query()->sole()->evidence['messages'], 'text');
        $this->assertSame(['Before'], $texts);
    }

    public function test_evidence_is_kept_as_it_was_and_encrypted(): void
    {
        $group = $this->group($this->concert(), $this->ana, [$this->me]);
        foreach (range(1, 9) as $i) {
            $messages[$i] = $this->message($group, $i % 2 === 0 ? $this->me : $this->ana, "Text {$i}", now()->subMinutes(20 - $i));
        }
        $this->send($this->me, 'message', $messages[5]->id)->assertNoContent();
        $messages[5]->delete();

        $report = Report::query()->sole();
        $this->assertSame('Text 5', $report->evidence['text']);
        $this->assertSame('Front row friends', $report->evidence['groupName']);
        $this->assertSame(['Text 2', 'Text 3', 'Text 4', 'Text 5', 'Text 6', 'Text 7', 'Text 8'], array_column($report->evidence['messages'], 'text'));
        $this->assertSame([true, false, true, false, true, false, true], array_column($report->evidence['messages'], 'byReporter'));
        $this->assertStringNotContainsString('Text', (string) DB::table('reports')->value('evidence'));
    }

    public function test_only_a_report_about_age_holds_an_age_and_none_holds_a_birth_date(): void
    {
        $this->send($this->me, 'user', $this->ana->id);
        $this->send($this->me, 'user', $this->ana->id, ['reason' => 'underage']);
        $evidence = Report::query()->get()->keyBy('reason')->map->evidence;
        $this->assertArrayNotHasKey('age', $evidence['spam']);
        $this->assertSame('I queue <b>early</b>', $evidence['spam']['about']);
        $this->assertSame(25, $evidence['underage']['age']);
        $this->assertStringNotContainsString($this->ana->birth_date->format('Y-m-d'), json_encode($evidence));
    }

    public function test_a_fan_concert_closes_after_reports_by_three_different_people(): void
    {
        $adder = User::factory()->create();
        $concert = $this->concert(['added_by' => $adder->id, 'checked' => false]);
        [$b, $c] = User::factory()->count(2)->create();
        foreach ([$this->me, $this->me, $this->me, $adder, $b] as $who) {
            $this->send($who, 'concert', Str::upper($concert->id), ['reason' => 'fake'])->assertNoContent();
        }
        $this->assertNull(Standing::closedReason($concert));
        $this->send($c, 'concert', $concert->id, ['reason' => 'fake'])->assertNoContent();
        $this->assertSame('checking', Standing::closedReason($concert));
    }

    public function test_guests_people_without_a_profile_and_too_many_reports_are_refused(): void
    {
        $this->assertCode('not_signed_in', $this->send(null, 'app', '')->assertStatus(401));
        $this->assertCode('profile_required', $this->send(User::factory()->withoutProfile()->create(), 'app', '')->assertStatus(403));
        foreach (range(1, 20) as $_) {
            $this->send($this->me, 'app', '')->assertNoContent();
        }
        $this->assertCode('too_many_attempts', $this->send($this->me, 'app', '')->assertStatus(429));
        $this->send($this->ana, 'app', '')->assertNoContent();
    }

    public function test_a_form_with_bytes_that_are_not_text_is_refused(): void
    {
        $token = $this->me->createToken('app')->plainTextToken;
        $form = ['targetType' => 'app', 'targetId' => '', 'reason' => 'spam', 'details' => "Look \xFF here"];
        $this->withToken($token)->post('/api/v1/reports', $form)->assertStatus(422)->assertJsonPath('error.code', 'invalid');
    }
}
