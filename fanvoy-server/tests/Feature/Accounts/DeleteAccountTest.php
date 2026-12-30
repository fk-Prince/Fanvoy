<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\EmailCodes;
use App\Events\Changed;
use App\Models\Admin;
use App\Models\Artist;
use App\Models\Concert;
use App\Models\Group;
use App\Models\IdentityCheck;
use App\Models\MeetingPoint;
use App\Models\Membership;
use App\Models\Message;
use App\Models\ModerationAction;
use App\Models\PushToken;
use App\Models\Report;
use App\Models\User;
use App\Support\Iso;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class DeleteAccountTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['fanvoy.account_deletion' => true]);
    }

    private function message(Group $group, User $from, string $text): Message
    {
        return Message::query()->create(['id' => (string) Str::uuid(), 'group_id' => $group->id, 'sender_id' => $from->id, 'text' => $text, 'sent_at' => now()]);
    }

    public function test_nothing_of_the_person_is_left(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('photos/mine.jpg', 'x');
        [$me, $friend] = User::factory()->count(2)->create();
        $me->update(['photo_path' => 'photos/mine.jpg', 'google_id' => 'g']);
        $me->favoriteArtists()->attach(Artist::query()->create(['name' => 'Zed']));
        $group = $this->group($this->concert(), $me, [$friend]);
        $this->message($group, $me, 'mine');
        $kept = $this->message($group, $friend, 'theirs');
        MeetingPoint::query()->create(['group_id' => $group->id, 'set_by' => $me->id, 'place' => 'Gate', 'at' => now()]);
        $this->block($me, User::factory()->create());
        $this->block(User::factory()->create(), $me);
        PushToken::query()->create(['user_id' => $me->id, 'token' => 'ExponentPushToken[a]', 'platform' => 'ios']);
        IdentityCheck::query()->create(['user_id' => $me->id, 'provider' => 'x', 'reference' => 'r', 'status' => 'pending']);
        DB::table('email_codes')->insert(['challenge_hash' => 'x', 'email_hash' => EmailCodes::addressHash($me->email), 'code_hash' => 'x', 'expires_at' => Iso::instant(now()), 'created_at' => Iso::instant(now())]);
        $me->createToken('other phone');

        $this->api($me, 'DELETE', '/auth/account')->assertNoContent();

        $this->assertDatabaseMissing('users', ['id' => $me->id]);
        foreach (['personal_access_tokens', 'push_tokens', 'identity_checks', 'email_codes', 'favorite_artists', 'blocks', 'meeting_points'] as $table) {
            $this->assertDatabaseCount($table, 0);
        }
        $this->assertSame([$kept->id], Message::query()->pluck('id')->all());
        $this->assertDatabaseMissing('plans', ['user_id' => $me->id]);
        Storage::disk('local')->assertMissing('photos/mine.jpg');
        $this->assertSame([$friend->id, 'forming'], [$group->refresh()->organizer_id, $group->status]);
        $this->assertSame([$friend->id], $group->memberships()->pluck('user_id')->all());
        $this->assertDatabaseHas('users', ['id' => $friend->id]);
    }

    public function test_groups_pass_on_recount_or_go(): void
    {
        [$me, $older, $newer, $asker, $organizer] = User::factory()->count(5)->create();
        $full = $this->group($this->concert(), $me, [$older, $newer], ['maximum_members' => 3]);
        $alone = $this->group($this->concert(), $me);
        $request = $this->membership($alone, $asker, 'requested');
        $theirs = $this->group($this->concert(), $organizer);
        $this->membership($theirs, $me, 'requested');
        // A group this person founded and left earlier belongs to someone else now.
        $left = $this->group($this->concert(), $organizer);
        $this->membership($left, $me, 'left');

        Event::fake([Changed::class]);
        $this->api($me, 'DELETE', '/auth/account')->assertNoContent();

        $this->assertSame([$older->id, 'forming'], [$full->refresh()->organizer_id, $full->status]);
        $this->assertNull(Group::query()->find($alone->id));
        $this->assertNull(Membership::query()->find($request->id));
        $this->assertNotNull(Group::query()->find($theirs->id));
        $this->assertSame(0, Membership::query()->where('user_id', $me->id)->count());
        $told = Event::dispatched(Changed::class)->flatMap(fn (array $e) => $e[0]->userIds)->unique();
        foreach ([$older, $newer, $asker, $organizer] as $person) {
            $this->assertContains($person->id, $told);
        }
    }

    public function test_added_concerts_stay_only_when_someone_needs_them(): void
    {
        [$me, $fan] = User::factory()->count(2)->create();
        $mine = ['added_by' => $me->id, 'checked' => false];
        $needed = $this->concert($mine, 'Needed');
        $this->plan($fan, $needed);
        $grouped = $this->concert($mine, 'Grouped');
        $this->group($grouped, $fan);
        $unneeded = $this->concert($mine, 'Unneeded');
        $this->plan($me, $unneeded);
        $this->plan($fan, $unneeded, ['status' => 'withdrawn']);
        $favorite = $this->concert($mine, 'Favorite');
        $fan->favoriteArtists()->attach($favorite->artists->first());
        $confirmed = $this->concert(['added_by' => $me->id, 'checked' => true], 'Confirmed');
        $removed = $this->concert([...$mine, 'removed_at' => now()], 'Removed');
        $other = $this->concert(['added_by' => $fan->id, 'checked' => false], 'Other');

        $this->api($me, 'DELETE', '/auth/account')->assertNoContent();

        $this->assertEqualsCanonicalizing([$needed->id, $grouped->id, $confirmed->id, $removed->id, $other->id], Concert::query()->pluck('id')->all());
        $this->assertSame([$fan->id], Concert::query()->whereNotNull('added_by')->pluck('added_by')->all());
        $this->assertEqualsCanonicalizing(['Needed', 'Grouped', 'Favorite', 'Confirmed', 'Removed', 'Other'], Artist::query()->pluck('name')->all());
        $this->assertDatabaseMissing('venues', ['id' => $unneeded->venue_id]);
    }

    public function test_reports_stay_without_the_person(): void
    {
        [$me, $other] = User::factory()->count(2)->create();
        $report = fn (?User $by, string $type, string $id, ?array $evidence) => Report::query()->create([
            'reporter_id' => $by?->id, 'target_type' => $type, 'target_id' => $id, 'reason' => 'scam', 'details' => 'asked for money', 'evidence' => $evidence,
        ]);
        $by = $report($me, 'user', $other->id, ['name' => 'Someone']);
        $about = $report($other, 'user', $me->id, ['name' => $me->display_name, 'about' => 'cheap tickets', 'city' => 'Lisbon', 'country' => 'PT']);
        $again = $report($other, 'user', $me->id, null);
        $message = $report($other, 'message', (string) Str::uuid(), ['authorId' => $me->id, 'text' => 'pay me']);
        $rows = [[$by, $me, true], [$about, $other, true], [$about, $me, false], [$again, $me, false], [$message, $me, false]];
        DB::table('report_people')->insert(array_map(fn (array $r): array => ['report_id' => $r[0]->id, 'person' => $r[1]->id, 'is_reporter' => $r[2]], $rows));
        $admin = Admin::query()->create(['name' => 'A', 'email' => 'a@example.com', 'password' => 'long enough']);
        $action = ModerationAction::query()->create(['admin_id' => $admin->id, 'action' => 'review', 'target_type' => 'user', 'target_id' => $me->id]);

        $this->api($me, 'DELETE', '/auth/account')->assertNoContent();

        $this->assertNull($by->refresh()->reporter_id);
        $this->assertSame([$other->id, 'Someone'], [$by->target_id, $by->evidence['name']]);
        $about->refresh();
        $this->assertStringStartsWith('deleted-user-', $about->target_id);
        $this->assertSame([$about->target_id, $about->target_id], [$again->refresh()->target_id, $action->refresh()->target_id]);
        $this->assertSame(['scam', 'asked for money', 'cheap tickets', 'Deleted account', ''], [$about->reason, $about->details, $about->evidence['about'], $about->evidence['name'], $about->evidence['city']]);
        $this->assertSame($about->target_id, $message->refresh()->evidence['authorId']);
        $this->assertSame('pay me', $message->evidence['text']);
    }

    public function test_it_works_without_a_profile_and_ends_the_session(): void
    {
        $me = User::factory()->withoutProfile()->create();
        $token = $me->createToken('t')->plainTextToken;
        $this->withToken($token)->deleteJson('/api/v1/auth/account')->assertNoContent();
        $this->app['auth']->forgetGuards();
        $this->assertCode('not_signed_in', $this->withToken($token)->getJson('/api/v1/auth/session'));
        $this->assertDatabaseCount('users', 0);
    }
}
