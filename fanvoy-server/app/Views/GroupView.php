<?php

declare(strict_types=1);

namespace App\Views;

use App\Domain\Safety\Blocks;
use App\Models\Group;
use App\Models\MeetingPoint;
use App\Models\Membership;
use App\Support\Iso;
use Illuminate\Database\Eloquent\Collection;

/** Whoever calls this has already checked that no block hides the group from the viewer. */
final class GroupView
{
    /** @return array<string, mixed> */
    public static function of(Group $group, string $viewerId): array
    {
        return self::many(new Collection([$group]), $viewerId)[0];
    }

    /**
     * People and concerts are read once for all groups together.
     *
     * @param  Collection<int, Group>  $groups
     * @param  ?array<string, array<string, mixed>>  $concertViews  by concert id, when the caller already has them for this viewer
     * @return array<int, array<string, mixed>>
     */
    public static function many(Collection $groups, string $viewerId, ?array $concertViews = null): array
    {
        $rows = Membership::query()->whereIn('group_id', $groups->modelKeys())
            ->where(fn ($q) => $q->where('status', 'member')->orWhere('user_id', $viewerId))
            ->with('user.favoriteArtists')->get()->groupBy('group_id');
        $requests = self::requests($groups, $rows, $viewerId);
        if ($concertViews === null) {
            $concerts = new Collection($groups->loadMissing('concert')->pluck('concert')->unique('id')->values()->all());
            $concertViews = array_column(ConcertView::many($concerts, $viewerId), null, 'id');
        }
        $points = MeetingPoint::query()->whereIn('group_id', $rows->flatten(1)->where('user_id', $viewerId)->where('status', 'member')->pluck('group_id'))
            ->get()->keyBy('group_id');

        return $groups->map(fn (Group $g): array => self::build($g, $rows->get($g->id, new Collection), $requests[$g->id] ?? [], $points->get($g->id), $concertViews[$g->concert_id], $viewerId))
            ->values()->all();
    }

    /**
     * @param  Collection<int, Membership>  $rows
     * @param  array<int, array<string, mixed>>  $requests
     * @param  ?MeetingPoint  $point  only when the viewer is a member
     * @param  array<string, mixed>  $concertView
     * @return array<string, mixed>
     */
    private static function build(Group $group, Collection $rows, array $requests, ?MeetingPoint $point, array $concertView, string $viewerId): array
    {
        $mine = $rows->firstWhere('user_id', $viewerId);
        $isMember = $mine?->status === 'member';
        $isOrganizer = $isMember && $group->organizer_id === $viewerId;

        $members = $rows->where('status', 'member')->map(fn (Membership $m): array => [
            // Someone who is suspended keeps their place, but nobody is told who they are or why.
            ...($m->user->suspended_at === null ? PublicUserView::of($m->user) : PublicUserView::withheld($m->user)),
            'isOrganizer' => $m->user_id === $group->organizer_id,
            'joinedAt' => self::reachedAt($m, 'member'),
            'isMe' => $m->user_id === $viewerId,
        ])->sortBy([['isOrganizer', 'desc'], ['joinedAt', 'asc'], ['id', 'asc']])->values()->all();

        return [
            'id' => $group->id,
            'name' => $group->name,
            'concert' => $concertView,
            'status' => $group->status,
            'maximumMembers' => $group->maximum_members,
            'openSpots' => $group->status === 'closed' ? 0 : max(0, $group->maximum_members - count($members)),
            'members' => $members,
            'viewer' => ['kind' => match (true) {
                $mine === null, $mine->status === 'left' => 'none',
                $isOrganizer => 'organizer',
                default => $mine->status,
            }],
            'requests' => $requests,
            'meetingPoint' => $isMember && $point !== null ? MeetingPointView::of($point) : null,
            'createdAt' => Iso::instant($group->created_at),
        ];
    }

    /**
     * Only for the groups that the viewer organizes, and only those who can be let in, see Groups::admit.
     *
     * @param  Collection<int, Group>  $groups
     * @param  \Illuminate\Support\Collection<string, Collection<int, Membership>>  $rows
     * @return array<string, array<int, array<string, mixed>>> by group
     */
    private static function requests(Collection $groups, \Illuminate\Support\Collection $rows, string $viewerId): array
    {
        $organized = $groups->filter(fn (Group $g): bool => $g->organizer_id === $viewerId
            && $rows->get($g->id)?->firstWhere('user_id', $viewerId)?->status === 'member')->modelKeys();
        if ($organized === []) {
            return [];
        }
        $hidden = Blocks::idsFor($viewerId);

        // Nothing changes a waiting row, so `updated_at` is when the person asked.
        return Group::query()->whereKey($organized)->with(['memberships' => fn ($q) => $q->where('status', 'requested')->whereNotIn('user_id', $hidden)
            ->whereHas('user', fn ($user) => $user->whereNull('suspended_at'))
            ->orderBy('updated_at')->orderBy('id')->limit(config('fanvoy.groups.requests_shown'))->with('user.favoriteArtists')])->get()
            ->mapWithKeys(fn (Group $g): array => [$g->id => $g->memberships->map(fn (Membership $m): array => [
                'membershipId' => $m->id, 'user' => PublicUserView::of($m->user), 'note' => $m->note, 'requestedAt' => self::reachedAt($m, 'requested'),
            ])->sortBy([['requestedAt', 'asc'], ['membershipId', 'asc']])->values()->all()])->all();
    }

    private static function reachedAt(Membership $membership, string $status): string
    {
        return Iso::instant($membership->lastChangeTo($status) ?? $membership->created_at);
    }
}
