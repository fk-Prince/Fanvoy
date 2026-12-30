<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Safety\ReportQueue;
use App\Domain\Safety\ReportTarget;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Message;
use App\Models\Report;
use App\Support\Iso;
use App\Views\ConcertView;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;

/** Who is in a group and how much happens there. Never what is said there, where they meet, or what someone wrote to be let in. */
final class AdminGroups
{
    public const array STATUSES = ['all', 'forming', 'open', 'full', 'closed'];

    private const int MOST_MEMBERS = 100;

    private const int MOST_REPORTS = 20;

    /** @return LengthAwarePaginator<int, Group> newest first */
    public static function page(string $status, string $text): LengthAwarePaginator
    {
        return self::query()->when($status !== 'all', fn (Builder $q) => $q->where('status', $status))
            ->when($text !== '', fn (Builder $q) => $q->where('name', 'ilike', Lists::containing($text)))
            ->orderByDesc('created_at')->orderByDesc('id')->paginate(20);
    }

    /** @return array<string, mixed> */
    public static function item(Group $group): array
    {
        return [
            'id' => $group->id, 'name' => $group->name, 'status' => $group->status,
            'concert' => ['id' => $group->concert->id, 'name' => ConcertView::name($group->concert), 'startsAt' => Iso::instant($group->concert->starts_at), 'timeZone' => $group->concert->venue->time_zone],
            'members' => (int) $group->getAttribute('member_count'), 'maximumMembers' => $group->maximum_members,
            'createdAt' => Iso::instant($group->created_at), 'openReports' => (int) $group->getAttribute('open_reports'),
        ];
    }

    /** @return ?array<string, mixed> */
    public static function detail(string $id): ?array
    {
        $group = self::query()->find($id);
        if ($group === null) {
            return null;
        }
        $counts = Message::query()->toBase()->where('group_id', $id)
            ->selectRaw("count(*) as messages, count(*) filter (where media_kind = 'photo') as photos, count(*) filter (where media_kind = 'video') as videos, count(pinned_at) as pins")->first();
        $item = self::item($group);

        return [
            ...$item,
            'members' => Membership::query()->with('user:id,display_name,suspended_at')->select(['id', 'user_id', 'status', 'history'])->where('group_id', $id)
                ->orderByRaw("array_position(array['member', 'requested', 'waitlisted', 'left', 'removed', 'declined'], status::text)")
                ->orderByRaw('user_id = ? desc', [$group->organizer_id])->orderBy('created_at')->orderBy('id')->limit(self::MOST_MEMBERS)->get()
                ->map(fn (Membership $m): array => [
                    'id' => $m->user_id, 'name' => (string) $m->user->display_name, 'role' => $m->user_id === $group->organizer_id ? 'organizer' : 'member',
                    'status' => $m->status, 'joinedAt' => self::joinedAt($m), 'isSuspended' => $m->user->suspended_at !== null,
                ])->all(),
            'memberCount' => $item['members'],
            'counts' => array_map(intval(...), (array) $counts),
            'reports' => array_map(ReportViews::item(...), ReportQueue::items(self::reported($id))),
        ];
    }

    /** When someone last became a member, or null if they never were one. */
    public static function joinedAt(Membership $membership): ?string
    {
        $at = $membership->lastChangeTo('member');

        return $at === null ? null : Iso::instant($at);
    }

    /** @return Builder<Group> */
    private static function query(): Builder
    {
        return Group::query()->with(['concert.artists', 'concert.venue'])
            ->withCount(['memberships as member_count' => fn (Builder $q) => $q->where('status', 'member')])
            ->selectSub(Report::query()->selectRaw('count(*)')->where('target_type', 'group')->where('status', '<>', 'closed')->whereRaw('reports.target_id = groups.id::text'), 'open_reports');
    }

    /** @return list<ReportTarget> */
    private static function reported(string $groupId): array
    {
        return Report::query()->where('status', '<>', 'closed')
            ->where(fn (Builder $q) => $q->where(fn (Builder $one) => $one->where('target_type', 'group')->where('target_id', $groupId))
                ->orWhere(fn (Builder $one) => $one->where('target_type', 'message')
                    ->whereRaw('exists (select 1 from messages m where m.group_id = ? and m.id::text = reports.target_id)', [$groupId])))
            ->groupBy('target_type', 'target_id')->select(['target_type', 'target_id'])->orderByRaw('max(created_at) desc')->limit(self::MOST_REPORTS)->get()
            ->map(fn (Report $r): ReportTarget => new ReportTarget($r->target_type, $r->target_id))->all();
    }
}
