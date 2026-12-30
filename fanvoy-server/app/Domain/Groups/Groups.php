<?php

declare(strict_types=1);

namespace App\Domain\Groups;

use App\Domain\Plans\Plans;
use App\Domain\Push\Notifier;
use App\Models\Group;
use App\Models\Membership;
use App\Models\User;
use App\Support\Changes;
use App\Support\ConcertLock;
use App\Support\DailyLimit;
use App\Support\PersonText;
use App\Support\ServiceError;
use App\Views\GroupView;
use Closure;
use Illuminate\Support\Str;

/**
 * What people do with groups. A port of `services/sample/groups.ts`, without its made-up organizers.
 * Input is checked where the app checks it, so that the first problem found is the same one.
 */
final class Groups
{
    /** @return array<string, mixed> */
    public static function get(User $viewer, string $groupId): array
    {
        return GroupView::of(GroupAccess::visible($groupId, $viewer->id), $viewer->id);
    }

    /** @return array<string, mixed> */
    public static function create(User $viewer, string $concertId, mixed $name, mixed $maximumMembers): array
    {
        $concertId = Str::lower($concertId);

        return ConcertLock::run(self::ids($concertId), function () use ($viewer, $concertId, $name, $maximumMembers): array {
            Plans::requireJoinable($concertId);
            Plans::active($viewer->id, $concertId) ?? throw new ServiceError('plan_required');
            $name = GroupName::clean($name);
            $size = self::size($maximumMembers);
            $asked = GroupNews::organizersAsked($viewer->id, $concertId);
            $group = GroupRules::found($concertId, $viewer->id, $name, $size, now());
            DailyLimit::count($viewer->id, 'group', config('fanvoy.groups.maximum_new_per_day'));
            Changes::notify($asked, ['groups']);
            Changes::notify([$viewer->id], ['groups', 'chat', 'concerts']);

            return GroupView::of($group, $viewer->id);
        });
    }

    /** @return array<string, mixed> */
    public static function update(User $viewer, string $groupId, mixed $name, mixed $maximumMembers): array
    {
        return self::locked($groupId, 'not_found', function () use ($viewer, $groupId, $name, $maximumMembers): array {
            $group = GroupAccess::organized($groupId, $viewer->id);
            $name = GroupName::clean($name);
            GroupRules::setMaximum($group, self::size($maximumMembers));
            $group->name = $name;
            $group->save();
            // The chat list shows the name too.
            GroupNews::tell($group->id, ['groups', 'chat']);

            return GroupView::of($group, $viewer->id);
        });
    }

    /** @return array<string, mixed> */
    public static function requestToJoin(User $viewer, string $groupId, mixed $note): array
    {
        [$view, $group, $rings] = self::locked($groupId, 'not_found', function () use ($viewer, $groupId, $note): array {
            $group = GroupAccess::visible($groupId, $viewer->id);
            Plans::requireJoinable($group->concert_id);
            Plans::active($viewer->id, $group->concert_id) ?? throw new ServiceError('plan_required');
            // An empty text arrives as null.
            $text = PersonText::clean($note ?? '', 200) ?? throw new ServiceError('invalid');
            $askedBefore = GroupRules::rowOf($group->id, $viewer->id)?->lastChangeTo('requested');
            GroupRules::request($group, $viewer->id, $text, now());
            DailyLimit::count($viewer->id, 'request', config('fanvoy.groups.maximum_requests_per_day'));
            Changes::notify([$group->organizer_id, $viewer->id], ['groups']);
            $rings = $askedBefore === null || $askedBefore->lte(now()->subMinutes(config('fanvoy.groups.quiet_minutes')));

            return [GroupView::of($group, $viewer->id), $group, $rings];
        });
        if ($rings) {
            Notifier::requestReceived($group, $viewer->id);
        }

        return $view;
    }

    /** @return ?array<string, mixed> null when the group is now hidden from them; the request is cancelled all the same */
    public static function cancelRequest(User $viewer, string $groupId): ?array
    {
        return self::locked($groupId, 'not_found', function () use ($viewer, $groupId): ?array {
            $group = Group::query()->findOrFail($groupId);
            $request = GroupRules::rowOf($group->id, $viewer->id);
            if ($request === null || ! GroupRules::isPending($request)) {
                throw new ServiceError('not_found');
            }
            GroupRules::move($request, 'left', now());
            Changes::notify([$group->organizer_id, $viewer->id], ['groups']);

            return GroupAccess::canSee($group->id, $viewer->id) ? GroupView::of($group, $viewer->id) : null;
        });
    }

    /** @return array<string, mixed> */
    public static function respond(User $viewer, string $groupId, string $membershipId, bool $accept): array
    {
        [$view, $group, $requesterId] = self::locked($groupId, 'not_found', function () use ($viewer, $groupId, $membershipId, $accept): array {
            $group = GroupAccess::organized($groupId, $viewer->id);
            $request = Str::isUuid($membershipId)
                ? Membership::query()->whereKey($membershipId)->where('group_id', $group->id)->first() : null;
            if ($request === null) {
                throw new ServiceError('not_found');
            }
            if ($accept) {
                self::admit($group, $request);
                GroupNews::tell($group->id, ['groups', 'chat']);
            } else {
                GroupRules::decline($group, $request->id, now());
                Changes::notify([$viewer->id, $request->user_id], ['groups']);
            }

            return [GroupView::of($group, $viewer->id), $group, $request->user_id];
        });
        Notifier::requestAnswered($group, $requesterId, $accept);

        return $view;
    }

    /** Works even when a block hides the group: nobody can be kept in one. */
    public static function leave(User $viewer, string $groupId): void
    {
        self::locked($groupId, 'not_allowed', function () use ($viewer, $groupId): void {
            $group = Group::query()->findOrFail($groupId);
            if (! GroupAccess::isMember($group->id, $viewer->id)) {
                throw new ServiceError('not_allowed');
            }
            GroupNews::endMembership($group, $viewer->id, 'left', now());
            Changes::notify([$viewer->id], ['concerts']);
        });
    }

    /** @return array<string, mixed> */
    public static function removeMember(User $viewer, string $groupId, string $userId): array
    {
        $userId = Str::lower($userId);

        return self::locked($groupId, 'not_found', function () use ($viewer, $groupId, $userId): array {
            $group = GroupAccess::organized($groupId, $viewer->id);
            if ($userId === $viewer->id) {
                throw new ServiceError('invalid');
            }
            if (! Str::isUuid($userId) || ! GroupAccess::isMember($group->id, $userId)) {
                throw new ServiceError('not_found');
            }
            GroupNews::endMembership($group, $userId, 'removed', now());

            return GroupView::of($group, $viewer->id);
        });
    }

    /** @return array<string, mixed> */
    public static function passOrganizer(User $viewer, string $groupId, mixed $userId): array
    {
        return self::locked($groupId, 'not_found', function () use ($viewer, $groupId, $userId): array {
            $group = GroupAccess::organized($groupId, $viewer->id);
            if (! is_string($userId)) {
                throw new ServiceError('invalid');
            }
            if (! Str::isUuid($userId)) {
                throw new ServiceError('not_found');
            }
            GroupRules::passRole($group, Str::lower($userId));
            GroupNews::tell($group->id, ['groups']);

            return GroupView::of($group, $viewer->id);
        });
    }

    /** Everything may have changed since the request was sent, so all of it is checked again here. */
    private static function admit(Group $group, Membership $request): void
    {
        Plans::requireJoinable($group->concert_id);
        $newcomer = User::query()->whereNull('suspended_at')->whereNotNull('profile_completed_at')->find($request->user_id);
        $plan = Plans::active($request->user_id, $group->concert_id);
        if ($newcomer === null || $plan === null) {
            throw new ServiceError('not_found');
        }
        // One answer for a block and for an age limit, so neither is revealed.
        if (GroupAccess::isHidden($group->id, $newcomer->id) || ! AgeFit::fits($group, $newcomer, $plan)) {
            throw new ServiceError('blocked');
        }
        $asked = GroupNews::organizersAsked($newcomer->id, $group->concert_id);
        GroupRules::accept($group, $request->id, now());
        Changes::notify($asked, ['groups']);
    }

    /**
     * Runs `$work` while nobody else can change this concert's groups. It has to load the group itself: what was read
     * before the lock may be old.
     *
     * @template T
     *
     * @param  Closure(): T  $work
     * @return T
     */
    private static function locked(string $groupId, string $codeIfUnknown, Closure $work): mixed
    {
        $concertId = Str::isUuid($groupId) ? Group::query()->whereKey($groupId)->value('concert_id') : null;
        if ($concertId === null) {
            throw new ServiceError($codeIfUnknown);
        }

        return ConcertLock::run($concertId, $work);
    }

    /** @return array<string> */
    private static function ids(string $concertId): array
    {
        return Str::isUuid($concertId) ? [$concertId] : [];
    }

    private static function size(mixed $maximumMembers): int
    {
        if (! is_int($maximumMembers)) {
            throw new ServiceError('invalid');
        }
        GroupRules::checkSize($maximumMembers);

        return $maximumMembers;
    }
}
