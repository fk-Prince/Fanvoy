<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Domain\Accounts\AccountDeletion;
use App\Domain\Admin\Health;
use App\Domain\Admin\Invitations;
use App\Domain\Safety\Moderation;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Concert;
use App\Models\Group;
use App\Models\MeetingPoint;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/** One of everything, with words that must never leave the server where they stand. */
trait FillsDatabase
{
    private Admin $owner;

    private Admin $moderator;

    private User $ana;

    private User $ben;

    private User $mia;

    private Group $group;

    private Concert $fanConcert;

    private Message $photo;

    private Message $video;

    /** @var array<string, string> what no answer may contain, by what it is */
    private array $secrets = [];

    private function fill(): void
    {
        config(['fanvoy.account_deletion' => true]);
        Storage::fake('local');
        $this->owner = $this->admin('owner', 'owner@example.com');
        $this->moderator = $this->admin('moderator', 'moderator@example.com');
        $this->ana = User::factory()->create([
            'display_name' => 'Ana', 'bio' => 'Loud guitars', 'password' => 'PASSWORD-OF-ANA', 'google_id' => 'GOOGLE-ID', 'apple_id' => 'APPLE-ID', 'photo_path' => 'photos/ana.jpg', 'birth_date' => '1991-03-17',
        ]);
        $this->ben = User::factory()->create(['display_name' => 'Ben', 'home_city' => 'HIDDEN-CITY', 'photo_path' => 'photos/hidden-ben.jpg', 'settings' => ['privacy' => ['showHomeCity' => false, 'showPhoto' => false]], 'birth_date' => '1992-04-18']);
        $this->mia = User::factory()->create(['display_name' => 'Mia', 'birth_date' => '1993-05-19']);
        User::factory()->withoutProfile()->create();
        $reporter = User::factory()->create(['display_name' => 'REPORTER-NAME']);

        $this->group = $this->group($this->concert(), $this->ana, [$this->ben, $this->mia]);
        $this->membership($this->group, $reporter, 'member');
        $this->membership($this->group, User::factory()->create(), 'requested')->update(['note' => 'PRIVATE-NOTE to the organizer']);
        MeetingPoint::query()->create(['group_id' => $this->group->id, 'set_by' => $this->ana->id, 'place' => 'MEETING-PLACE', 'at' => '2027-06-06 06:06:06.606+00', 'note' => 'MEETING-NOTE', 'latitude' => 12.345678, 'longitude' => 98.765432]);
        $path = fn (string $name): array => ['media_path' => "chat/{$name}", 'media_width' => 40, 'media_height' => 30];
        foreach (['reported.jpg', 'reported.mp4', 'still.jpg', 'unreported.jpg'] as $file) {
            Storage::disk('local')->put("chat/{$file}", $file);
        }
        foreach (['UNREPORTED-WORDS long before', 'UNREPORTED-WORDS again', 'said just before', 'said just before', 'said just before'] as $text) {
            $this->message($this->group, $this->ben, $text);
            $this->travel(1)->seconds();
        }
        $this->photo = $this->message($this->group, $this->ana, 'Reported words', ['media_kind' => 'photo', ...$path('reported.jpg'), 'pinned_at' => now()]);
        $this->travel(1)->seconds();
        $this->video = $this->message($this->group, $this->ana, '', ['media_kind' => 'video', ...$path('reported.mp4'), 'media_poster_path' => 'chat/still.jpg']);
        foreach (['said after', 'said after', 'said after', 'UNREPORTED-WORDS long after'] as $text) {
            $this->travel(1)->seconds();
            $this->message($this->group, $this->ben, $text);
        }
        $this->message($this->group, $this->ben, 'UNREPORTED-WORDS with a photo', ['media_kind' => 'photo', ...$path('unreported.jpg')]);

        $this->fanConcert = $this->concert(['checked' => false, 'added_by' => $this->mia->id], 'Fan Band');
        $this->plan($this->ana, $this->fanConcert, ['origin_city' => 'PLAN-ORIGIN', 'ticket_section' => 'PLAN-SECTION']);
        $this->report($reporter, 'message', $this->photo->id, 'scam', 'Wants money');
        $this->report($reporter, 'message', $this->video->id, 'harassment');
        $this->report($reporter, 'user', $this->ana->id, 'underage');
        $this->report($reporter, 'user', $this->ben->id);
        $this->report($reporter, 'group', $this->group->id, 'unsafe');
        $this->report($reporter, 'concert', $this->fanConcert->id, 'fake');
        $this->report($reporter, 'app', '', 'other', 'The map is blank');
        Report::query()->where('target_type', 'message')->get()->each(fn (Report $r) => $r->update(['reporter_id' => $reporter->id]));

        Moderation::review($this->moderator, new ReportTarget('user', $this->ana->id), 'Looking at it');
        Moderation::suspend($this->owner, $this->ben, 'Sent threats');
        $gone = User::factory()->create(['email' => 'gone@example.com', 'display_name' => 'GONE-NAME']);
        $this->report($reporter, 'user', $gone->id, 'scam');
        Moderation::suspend($this->owner, $gone, 'Sold fake tickets');
        app(AccountDeletion::class)->delete($gone->id);
        $code = Invitations::make($this->owner, 'invited@example.com', 'moderator', 'Helps at weekends')['code'];
        $phone = $this->mia->createToken('phone')->plainTextToken;
        $this->mia->tokens()->update(['last_used_at' => now()]);
        Health::beat();

        $this->secrets = [
            'birth date' => '1991-03-17', 'hidden birth date' => '1992-04-18', 'another birth date' => '1993-05-19',
            'password' => 'PASSWORD-OF-ANA', 'hash' => $this->ana->refresh()->password, 'admin hash' => $this->owner->password, 'any hash' => '$2y$',
            'token' => Str::after($phone, '|'), 'token hash' => hash('sha256', Str::after($phone, '|')), 'admin token' => 'fva_',
            'admin token hash' => hash('sha256', $this->tokenOf($this->owner)), 'code' => $code, 'code hash' => hash('sha256', $code),
            'google id' => 'GOOGLE-ID', 'apple id' => 'APPLE-ID', 'file name' => 'chat\/', 'photo file' => 'photos\/ana.jpg', 'hidden photo' => 'hidden-ben',
            'meeting place' => 'MEETING-', 'meeting time' => '2027-06-06', 'meeting latitude' => '12.345', 'meeting longitude' => '98.765',
            'note' => 'PRIVATE-NOTE', 'unreported' => 'UNREPORTED-WORDS', 'who reported' => 'REPORTER-NAME', 'reporter id' => $reporter->id,
            'hidden city' => 'HIDDEN-CITY', 'plan' => 'PLAN-', 'deleted person' => 'GONE-NAME', 'deleted address' => 'gone@example.com',
        ];
    }

    /** @return list<array{string, string}> every GET address with what it shows, and the name of its type in docs/admin-api.ts */
    private function addresses(): array
    {
        $all = [
            ['/me', 'Me'], ['/overview', 'Overview'], ['/health', 'Health'], ['/log', 'Log'], ["/log?admin={$this->owner->id}&action=suspend", 'Log'],
            ['/invitations', 'List<Invitation>'], ['/admins', 'List<AdminRow>'], ['/suspended', 'Suspended'], ['/suspended?page=2&deleted=2', 'Suspended'],
            ['/people?q=ana%40example', 'List<PersonItem>'], ['/groups?q=front', 'List<GroupItem>'], ['/concerts?filter=all&q=band', 'List<ConcertItem>'],
        ];
        foreach (['received', 'reviewing', 'closed'] as $status) {
            $all[] = ["/reports?status={$status}", 'ReportList'];
        }
        foreach (['all', 'active', 'suspended', 'unfinished'] as $status) {
            $all[] = ["/people?status={$status}", 'List<PersonItem>'];
        }
        foreach (['all', 'forming', 'open', 'full', 'closed'] as $status) {
            $all[] = ["/groups?status={$status}", 'List<GroupItem>'];
        }
        foreach (['waiting', 'upcoming', 'past', 'cancelled', 'all'] as $filter) {
            $all[] = ["/concerts?filter={$filter}", 'List<ConcertItem>'];
        }
        foreach (Report::query()->distinct()->get(['target_type', 'target_id']) as $target) {
            $all[] = ["/reports/{$target->target_type}/".($target->target_id === '' ? 'all' : $target->target_id), 'ReportDetail'];
        }
        foreach (User::query()->pluck('id') as $id) {
            $all[] = ["/people/{$id}", 'PersonDetail'];
        }
        foreach (Group::query()->pluck('id') as $id) {
            $all[] = ["/groups/{$id}", 'GroupDetail'];
        }
        foreach (Concert::query()->pluck('id') as $id) {
            $all[] = ["/concerts/{$id}", 'ConcertDetail'];
        }

        return $all;
    }
}
