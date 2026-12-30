<?php

declare(strict_types=1);

namespace Tests\Feature\Push;

use App\Domain\Push\CheckReceipts;
use App\Domain\Push\Expo;
use App\Domain\Push\Kind;
use App\Domain\Push\Notifier;
use App\Domain\Push\SendPush;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Message;
use App\Models\PushToken;
use App\Models\User;
use App\Support\Iso;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

class PushTest extends TestCase
{
    private User $ana;

    private User $ben;

    private User $me;

    private Concert $concert;

    private Group $group;

    /** @var array<string, mixed> token to the ticket Expo answers with, everything else is fine */
    private array $tickets = [];

    /** @var array<string, mixed> token to receipt */
    private array $receipts = [];

    private int $status = 200;

    protected function setUp(): void
    {
        parent::setUp();
        config(['fanvoy.push.enabled' => true, 'fanvoy.push.access_token' => null]);
        [$this->ana, $this->ben, $this->me] = User::factory()->count(3)->create()->all();
        foreach (['ana' => $this->ana, 'ben' => $this->ben, 'me' => $this->me] as $name => $user) {
            $this->token($user, $name);
        }
        $this->concert = $this->concert();
        $this->group = $this->group($this->concert, $this->ana, [$this->ben, $this->me]);
        Http::fake(['exp.host/*' => function (Request $request) {
            if ($this->status !== 200) {
                return Http::response(['errors' => [['code' => 'SOME_CODE', 'message' => 'about "ExponentPushToken[ana]"']]], $this->status);
            }
            if (str_ends_with($request->url(), '/getReceipts')) {
                return Http::response(['data' => collect($request['ids'])->mapWithKeys(fn (string $id): array => [$id => $this->receipts[$id] ?? ['status' => 'ok']])->all()]);
            }

            return Http::response(['data' => array_map(fn (array $m): array => $this->tickets[$m['to']] ?? ['status' => 'ok', 'id' => "ticket-{$m['to']}"], $request->data())]);
        }]);
    }

    private function token(User $user, string $name): string
    {
        PushToken::query()->create(['user_id' => $user->id, 'token' => "ExponentPushToken[{$name}]", 'platform' => 'ios']);

        return "ExponentPushToken[{$name}]";
    }

    private function message(?User $from = null): Message
    {
        return Message::query()->create(['id' => (string) Str::uuid(), 'group_id' => $this->group->id, 'sender_id' => ($from ?? $this->me)->id, 'text' => 'Meet at the blue door', 'sent_at' => now()]);
    }

    /** @return array<array<string, mixed>> */
    private function sent(): array
    {
        return Http::recorded(fn (Request $r): bool => str_ends_with($r->url(), '/send'))->flatMap(fn (array $pair): array => $pair[0]->data())->values()->all();
    }

    /** @param  array<string>  $names */
    private function assertTold(array $names): void
    {
        $told = array_map(fn (array $m): string => Str::between($m['to'], '[', ']'), $this->sent());
        sort($told);
        $this->assertSame($names, $told);
    }

    public function test_a_message_tells_the_other_members_in_general_words(): void
    {
        $this->api($this->me, 'POST', "/groups/{$this->group->id}/messages", ['clientId' => (string) Str::uuid(), 'text' => 'Meet at the blue door'])->assertOk();
        $this->assertTold(['ana', 'ben']);
        $this->assertSame(['title' => 'Fanvoy', 'body' => 'You have new messages in a group chat.', 'sound' => 'default', 'data' => ['type' => 'message', 'groupId' => $this->group->id]],
            collect($this->sent()[0])->except('to')->all());
        $body = Http::recorded()->map(fn (array $pair): string => $pair[0]->body())->implode('');
        foreach (['blue door', $this->me->display_name, $this->group->name, 'Lisbon', 'Harbor', 'Comets', $this->me->id] as $private) {
            $this->assertStringNotContainsString((string) $private, $body);
        }
    }

    public function test_nothing_is_queued_or_sent_when_push_is_off(): void
    {
        config(['fanvoy.push.enabled' => false]);
        Bus::fake();
        Notifier::messageSent($this->message());
        Bus::assertNothingDispatched();
        (new SendPush(Kind::Message, $this->message()->id))->handle();
        (new CheckReceipts(['t' => ['id' => (string) Str::uuid(), 'at' => (string) now()]]))->handle();
        Http::assertNothingSent();
    }

    public function test_the_queued_job_holds_no_text_and_waits_for_the_commit(): void
    {
        config(['queue.default' => 'database']);
        DB::transaction(function (): void {
            Notifier::messageSent($this->message());
            $this->assertSame(0, DB::table('jobs')->count());
        });
        $payload = (string) DB::table('jobs')->sole()->payload;
        $this->assertStringNotContainsString('blue door', $payload);
        try {
            DB::transaction(function (): void {
                Notifier::messageSent($this->message());
                throw new RuntimeException('undone');
            });
        } catch (RuntimeException) {
        }
        $this->assertSame(1, DB::table('jobs')->count());
    }

    public function test_switched_off_blocked_suspended_and_former_people_are_not_told(): void
    {
        $people = User::factory()->count(3)->create();
        $people->each(fn (User $u, int $i): string => $this->token($u, "p{$i}"));
        $this->group->update(['maximum_members' => 6]);
        $people->each(fn (User $u) => $this->membership($this->group, $u));
        $this->ana->update(['settings' => ['notifications' => ['messages' => false]]]);
        $this->block($people[0], $this->me);
        $this->block($this->me, $people[1]);
        $people[2]->update(['suspended_at' => now()]);
        Notifier::messageSent($this->message());
        $this->assertTold(['ben']);
        Membership::query()->where('user_id', $this->ben->id)->update(['status' => 'left']);
        $this->travel(1)->hours();
        Notifier::messageSent($this->message());
        $this->assertTold(['ben']);
    }

    public function test_everything_is_checked_again_when_the_job_runs(): void
    {
        $message = $this->message();
        $job = new SendPush(Kind::Message, $message->id);
        $this->block($this->ana, $this->me);
        Membership::query()->where('user_id', $this->ben->id)->update(['last_read_at' => Iso::instant(now())]);
        $job->handle();
        $message->delete();
        $job->handle();
        Http::assertNothingSent();
    }

    public function test_a_suspended_sender_reaches_nobody(): void
    {
        $this->me->update(['suspended_at' => now()]);
        Notifier::messageSent($this->message());
        Http::assertNothingSent();
    }

    public function test_one_message_notification_per_chat_until_it_is_read_or_minutes_pass(): void
    {
        Notifier::messageSent($this->message());
        Notifier::messageSent($this->message());
        $this->assertTold(['ana', 'ben']);
        $this->api($this->ana, 'POST', "/groups/{$this->group->id}/read")->assertNoContent();
        $this->travel(1)->minutes();
        Notifier::messageSent($this->message());
        $this->assertTold(['ana', 'ana', 'ben']);
        $this->travel(5)->minutes();
        Notifier::messageSent($this->message());
        $this->assertTold(['ana', 'ana', 'ana', 'ben', 'ben']);
    }

    public function test_a_failed_attempt_is_repeated_for_the_same_people(): void
    {
        $job = new SendPush(Kind::Message, $this->message()->id);
        $this->status = 503;
        $message = '';
        try {
            $job->handle();
        } catch (RuntimeException $error) {
            $message = $error->getMessage();
        }
        $this->assertSame('Expo push answered 503', $message);
        $this->status = 200;
        $job->handle();
        $this->assertTold(['ana', 'ana', 'ben', 'ben']);
        $this->assertGreaterThan(1, $job->tries);
        $this->assertCount($job->tries - 1, $job->backoff);
    }

    public function test_a_refused_request_is_not_repeated_and_logged_without_tokens(): void
    {
        $this->status = 400;
        Log::spy();
        (new SendPush(Kind::Message, $this->message()->id))->handle();
        Log::shouldHaveReceived('warning')->once()->with('Expo push refused a request', ['status' => 400, 'codes' => ['SOME_CODE']]);
    }

    public function test_a_phone_that_is_gone_is_forgotten(): void
    {
        $error = ['status' => 'error', 'message' => 'gone', 'details' => ['error' => 'DeviceNotRegistered']];
        $this->tickets['ExponentPushToken[ana]'] = $error;
        $this->receipts['ticket-ExponentPushToken[ben]'] = $error;
        Notifier::messageSent($this->message());
        $this->assertSame(['ExponentPushToken[me]'], PushToken::query()->pluck('token')->all());
    }

    public function test_receipts_are_asked_for_later_and_spare_a_phone_that_signed_up_again(): void
    {
        Bus::fake([CheckReceipts::class]);
        Notifier::messageSent($this->message());
        $job = Bus::dispatched(CheckReceipts::class)->sole();
        $this->assertSame(15, (int) round(now()->diffInMinutes($job->delay)));
        $this->travel(10)->minutes();
        $this->api($this->me, 'PUT', '/push-tokens', ['token' => 'ExponentPushToken[ben]', 'platform' => 'ios'])->assertNoContent();
        $this->receipts['ticket-ExponentPushToken[ben]'] = ['status' => 'error', 'details' => ['error' => 'DeviceNotRegistered']];
        $job->handle();
        $this->assertSame(3, PushToken::query()->count());
    }

    public function test_the_organizer_hears_about_a_request_while_it_is_open(): void
    {
        $eli = User::factory()->create();
        $request = $this->membership($this->group, $eli, 'requested');
        Notifier::requestReceived($this->group, $eli->id);
        $this->assertTold(['ana']);
        $this->assertSame(['type' => 'request_received', 'groupId' => $this->group->id], $this->sent()[0]['data']);
        $block = $this->block($eli, $this->ana);
        Notifier::requestReceived($this->group, $eli->id);
        $block->delete();
        $request->update(['status' => 'left']);
        Notifier::requestReceived($this->group, $eli->id);
        $this->assertTold(['ana']);
    }

    public function test_the_answer_goes_to_the_person_who_asked(): void
    {
        Notifier::requestAnswered($this->group, $this->me->id, true);
        $this->assertTold(['me']);
        $this->assertSame('request_accepted', $this->sent()[0]['data']['type']);
        // The answer no longer holds.
        Notifier::requestAnswered($this->group, $this->me->id, false);
        Membership::query()->where('user_id', $this->me->id)->update(['status' => 'declined']);
        $block = $this->block($this->ben, $this->me);
        Notifier::requestAnswered($this->group, $this->me->id, false);
        $this->assertTold(['me']);
        $block->delete();
        $this->me->update(['settings' => ['notifications' => ['requests' => false]]]);
        Notifier::requestAnswered($this->group, $this->me->id, false);
        $this->assertTold(['me']);
        $this->me->update(['settings' => []]);
        Notifier::requestAnswered($this->group, $this->me->id, false);
        $this->assertTold(['me', 'me']);
    }

    public function test_a_concert_change_reaches_everyone_with_a_plan_and_opens_their_own_group(): void
    {
        $alone = User::factory()->create();
        $this->token($alone, 'alone');
        $this->plan($alone, $this->concert);
        $withdrawn = User::factory()->create();
        $this->token($withdrawn, 'withdrawn');
        $this->plan($withdrawn, $this->concert, ['status' => 'withdrawn']);
        $this->ben->update(['settings' => ['notifications' => ['concertChanges' => false]]]);
        Notifier::concertChanged($this->concert);
        $this->assertTold(['alone', 'ana', 'me']);
        $groups = collect($this->sent())->pluck('data.groupId', 'to');
        $this->assertNull($groups['ExponentPushToken[alone]']);
        $this->assertSame($this->group->id, $groups['ExponentPushToken[me]']);
        $this->assertSame(['type' => 'concert_changed', 'groupId' => null, 'concertId' => $this->concert->id], collect($this->sent())->firstWhere('to', 'ExponentPushToken[alone]')['data']);
        $body = Http::recorded()->map(fn (array $pair): string => $pair[0]->body())->implode('');
        foreach (['Comets', 'Lisbon', 'Harbor', $this->concert->starts_at->format('Y-m-d')] as $fact) {
            $this->assertStringNotContainsString($fact, $body);
        }
    }

    public function test_phones_are_told_a_hundred_at_a_time_and_each_once(): void
    {
        $many = User::factory()->count(Expo::BATCH + 20)->create();
        $many->each(function (User $u, int $i): void {
            $this->plan($u, $this->concert);
            $this->token($u, "n{$i}");
        });
        Notifier::concertChanged($this->concert);
        $sizes = Http::recorded(fn (Request $r): bool => str_ends_with($r->url(), '/send'))->map(fn (array $pair): int => count($pair[0]->data()))->values()->all();
        $this->assertSame([100, 23], $sizes);
        $this->assertCount(123, array_unique(array_column($this->sent(), 'to')));
    }

    public function test_the_access_token_is_only_sent_when_there_is_one(): void
    {
        Notifier::concertChanged($this->concert);
        Http::assertSent(fn (Request $r): bool => ! $r->hasHeader('Authorization'));
        config(['fanvoy.push.access_token' => 'made-up']);
        Notifier::concertChanged($this->concert);
        Http::assertSent(fn (Request $r): bool => $r->hasHeader('Authorization', 'Bearer made-up'));
    }

    public function test_a_batch_that_went_out_is_not_sent_again_when_asking_for_receipts_cannot_be_queued(): void
    {
        $job = new SendPush(Kind::Message, $this->message()->id);
        Bus::shouldReceive('dispatch')->once()->andThrow(new RuntimeException('The queue is down'));
        // An error here would make the worker send all of it a second time.
        $job->handle();
        $this->assertTold(['ana', 'ben']);
    }
}
