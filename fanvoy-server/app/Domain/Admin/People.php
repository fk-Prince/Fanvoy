<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Accounts\EmailCodes;
use App\Domain\Accounts\SuspensionFingerprints;
use App\Domain\Safety\Evidence;
use App\Domain\Safety\ReportQueue;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Concert;
use App\Models\Membership;
use App\Models\Message;
use App\Models\Plan;
use App\Models\Report;
use App\Models\User;
use App\Support\Iso;
use App\Views\ConcertView;
use App\Views\PhotoUrl;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

/**
 * What the website shows about the app's users. Columns are named one by one: a birth date or a password is not even read.
 * What a person hides from others in the app, their city or photo, is not shown here either.
 */
final class People
{
    public const array STATUSES = ['all', 'active', 'suspended', 'unfinished'];

    private const array COLUMNS = ['id', 'display_name', 'home_city', 'home_country', 'settings', 'created_at', 'suspended_at', 'profile_completed_at'];

    private const int MOST_GROUPS = 50;

    private const int MOST_CONCERTS = 50;

    private const int MOST_REPORTS = 20;

    /** @return LengthAwarePaginator<int, User> newest first */
    public static function page(string $status, string $text): LengthAwarePaginator
    {
        return self::query()
            ->when($status !== 'all', fn (Builder $q) => match ($status) {
                'suspended' => $q->whereNotNull('suspended_at'),
                'active' => $q->whereNull('suspended_at')->whereNotNull('profile_completed_at'),
                'unfinished' => $q->whereNull('suspended_at')->whereNull('profile_completed_at'),
            })
            // An address only as a whole, so that nobody can go through them.
            ->when($text !== '', fn (Builder $q) => $q->where(fn (Builder $one) => $one->where('display_name', 'ilike', Lists::containing($text))
                ->when(str_contains($text, '@'), fn (Builder $o) => $o->orWhere('email', EmailCodes::normalize($text)))))
            ->orderByDesc('created_at')->orderByDesc('id')->paginate(20);
    }

    /** @return LengthAwarePaginator<int, User> those suspended last first */
    public static function suspended(): LengthAwarePaginator
    {
        return User::query()->select(['id', 'display_name', 'suspended_at'])->whereNotNull('suspended_at')
            ->orderByDesc('suspended_at')->orderBy('id')->paginate(20);
    }

    /** @return array<string, mixed> */
    public static function item(User $user): array
    {
        $showsCity = $user->setting('privacy', 'showHomeCity');

        return [
            'id' => $user->id,
            'name' => $user->display_name,
            'city' => $showsCity ? $user->home_city : null,
            'country' => $showsCity ? $user->home_country : null,
            'joinedAt' => Iso::instant($user->created_at),
            'lastActiveAt' => $user->getAttribute('last_active_at') === null ? null : Iso::instant($user->getAttribute('last_active_at')),
            'status' => match (true) {
                $user->suspended_at !== null => 'suspended',
                $user->profile_completed_at === null => 'unfinished',
                default => 'active',
            },
            'openReports' => $user->getAttribute('open_reports'),
        ];
    }

    /** @return ?array<string, mixed> */
    public static function detail(string $id, Admin $viewer): ?array
    {
        $user = self::query()->addSelect(['email', 'verification', 'photo_path', 'bio'])
            ->selectRaw('password is not null as has_password, google_id is not null as has_google, apple_id is not null as has_apple')->find($id);
        if ($user === null) {
            return null;
        }

        return [
            ...self::item($user),
            'suspendedAt' => $user->suspended_at === null ? null : Iso::instant($user->suspended_at),
            'email' => $user->email,
            'signInMethods' => array_values(array_filter(['password', 'google', 'apple'], fn (string $m): bool => (bool) $user->getAttribute("has_{$m}"))),
            'verified' => $user->verification !== 'none',
            'photo' => $user->suspended_at === null && Route::has('photo') && $user->setting('privacy', 'showPhoto') ? PhotoUrl::of($user) : null,
            'bio' => $user->bio,
            'groups' => self::groups($id),
            'upcomingConcerts' => self::upcoming($id),
            'counts' => [
                'groups' => Membership::query()->where('user_id', $id)->where('status', 'member')->count(),
                'plans' => Plan::query()->where('user_id', $id)->where('status', 'active')->count(),
                'messages' => Message::query()->where('sender_id', $id)->count(),
            ],
            'reports' => array_map(ReportViews::item(...), ReportQueue::items(self::reported($id))),
            'decisions' => Decisions::about([new ReportTarget('user', $id)], $viewer),
            'action' => $user->suspended_at === null ? 'suspend' : 'lift',
        ];
    }

    /** @return array{people: array<string, mixed>, deleted: array<string, mixed>} */
    public static function suspendedLists(): array
    {
        return [
            'people' => Lists::of(self::suspended(), fn (User $u): array => ['id' => $u->id, 'name' => $u->display_name, 'suspendedAt' => Iso::instant($u->suspended_at)]),
            'deleted' => Lists::of(SuspensionFingerprints::people(), fn (object $row): array => [
                'label' => $row->person, 'labels' => explode(',', $row->labels), 'suspendedAt' => Iso::instant(Carbon::parse($row->suspended_at)),
            ]),
        ];
    }

    /** @return Builder<User> */
    private static function query(): Builder
    {
        return User::query()->select(self::COLUMNS)
            ->selectSub(DB::table('personal_access_tokens')->selectRaw('max(last_used_at)')->where('tokenable_type', (new User)->getMorphClass())->whereColumn('tokenable_id', 'users.id'), 'last_active_at')
            ->selectSub(Report::query()->selectRaw('count(*)')->where('target_type', 'user')->where('status', '<>', 'closed')->whereRaw('reports.target_id = users.id::text'), 'open_reports')
            ->withCasts(['last_active_at' => 'datetime', 'open_reports' => 'integer']);
    }

    /** @return list<array<string, mixed>> */
    private static function groups(string $userId): array
    {
        return Membership::query()->with(['group.concert.artists'])->where('user_id', $userId)
            ->orderByRaw("status <> 'member'")->orderByDesc('created_at')->orderBy('id')->limit(self::MOST_GROUPS)->get()
            ->map(fn (Membership $m): array => [
                'id' => $m->group_id, 'name' => $m->group->name, 'status' => $m->group->status, 'concert' => ConcertView::name($m->group->concert),
                'role' => $m->group->organizer_id === $userId ? 'organizer' : 'member', 'membership' => $m->status,
                'joinedAt' => AdminGroups::joinedAt($m),
            ])->all();
    }

    /** @return list<array<string, mixed>> */
    private static function upcoming(string $userId): array
    {
        return Concert::query()->with(['venue', 'artists'])
            ->whereIn('id', Plan::query()->select('concert_id')->where('user_id', $userId)->where('status', 'active'))
            ->where('ends_at', '>', Iso::instant(now()))->orderBy('starts_at')->orderBy('id')->limit(self::MOST_CONCERTS)->get()
            ->map(fn (Concert $c): array => [
                'id' => $c->id, 'name' => ConcertView::name($c), 'city' => $c->venue->city, 'country' => $c->venue->country,
                'startsAt' => Iso::instant($c->starts_at), 'timeZone' => $c->venue->time_zone, 'status' => $c->removed_at === null ? $c->status : 'cancelled',
            ])->all();
    }

    /**
     * What was reported that this person answers for. Not what they reported themselves, and not a report that only shows a
     * message of theirs next to the reported one.
     *
     * @return list<ReportTarget>
     */
    private static function reported(string $userId): array
    {
        return Report::query()->whereIn('id', DB::table('report_people')->select('report_id')->where('person', $userId)->where('is_reporter', false))
            ->orderByDesc('created_at')->limit(self::MOST_REPORTS * 5)->get()
            ->filter(function (Report $r) use ($userId): bool {
                $evidence = Evidence::read($r);

                return $r->target_id === $userId || ($r->target_type !== 'concert' && is_array($evidence) && ($evidence['authorId'] ?? null) === $userId);
            })
            ->unique(fn (Report $r): string => "{$r->target_type}:{$r->target_id}")->take(self::MOST_REPORTS)
            ->map(fn (Report $r): ReportTarget => new ReportTarget($r->target_type, $r->target_id))->values()->all();
    }
}
