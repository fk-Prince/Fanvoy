<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Domain\Accounts\Profiles;
use App\Domain\Groups\GroupNews;
use App\Domain\Groups\GroupRules;
use App\Models\Block;
use App\Models\Group;
use App\Models\MeetingPoint;
use App\Models\Membership;
use App\Models\Message;
use App\Models\User;
use App\Support\Changes;
use App\Support\Iso;
use App\Support\ServiceError;
use DateTimeInterface;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Blocking
{
    private const array OWN_TOPICS = ['safety', 'groups', 'chat'];

    public static function block(string $viewerId, string $otherId): void
    {
        $otherId = Str::lower($otherId);
        if ($otherId === $viewerId) {
            throw new ServiceError('invalid');
        }
        if (! Str::isUuid($otherId)) {
            throw new ServiceError('not_found');
        }
        $found = false;
        $wasApart = null;
        PeopleLock::run([$viewerId, $otherId], function () use ($viewerId, $otherId, &$found, &$wasApart): void {
            // Kept from the first run: this may run twice, and the second time the block is there.
            $wasApart ??= Blocks::between($viewerId, $otherId);
            // Locked, so that someone who deletes the account now either takes this block along or is already gone.
            $people = User::query()->whereKey([$viewerId, $otherId])->orderBy('id')->sharedLock()->get(['id', 'suspended_at'])->keyBy('id');
            if ($people->get($viewerId)?->suspended_at !== null) {
                throw new ServiceError('account_suspended');
            }
            $found = $people->has($otherId);
            if (! $found) {
                self::blockUnknown($viewerId, $otherId);

                return;
            }
            // The same block may be on its way twice. The second one waits here and then changes nothing.
            $now = now()->format((new Block)->getDateFormat());
            Block::query()->insertOrIgnore([
                'id' => (new Block)->newUniqueId(), 'blocker_id' => $viewerId, 'blocked_id' => $otherId,
                'blocked_name' => self::visibleName($viewerId, $otherId), 'created_at' => $now, 'updated_at' => $now,
            ]);
            self::separate($viewerId, $otherId, now());
        });
        Changes::notify([$viewerId], self::OWN_TOPICS);
        if ($found && ! $wasApart) {
            self::tellOther($viewerId, $otherId);
        }
    }

    /** Leaves the groups that a returning block finds them both in. */
    public static function separateNow(string $viewerId, string $otherId): void
    {
        PeopleLock::run([$viewerId, $otherId], function () use ($viewerId, $otherId): void {
            if (Blocks::between($viewerId, $otherId)) {
                self::separate($viewerId, $otherId, now());
            }
        });
    }

    /** Someone hidden gets 204 and appears in the list, so an id that belongs to nobody must do the same. */
    private static function blockUnknown(string $viewerId, string $otherId): void
    {
        $listed = KeptBlocks::of($viewerId, $otherId)->exists()
            || Block::query()->where('blocker_id', $viewerId)->where('shown_id', $otherId)->exists();
        if (! $listed) {
            DB::table('unknown_blocks')->insertOrIgnore(['blocker_id' => $viewerId, 'blocked_id' => $otherId, 'created_at' => Iso::instant(now())]);
        }
    }

    /** The other person's own block, if any, stays. Groups are not restored. */
    public static function unblock(string $viewerId, string $otherId): void
    {
        if (! Str::isUuid($otherId)) {
            return;
        }
        $unknown = DB::table('unknown_blocks')->where('blocker_id', $viewerId)->where('blocked_id', $otherId)->delete();
        // The other person may be deleting the account or coming back right now, which moves the block. So look on both sides.
        $person = self::deleteBlock($viewerId, $otherId);
        $kept = KeptBlocks::of($viewerId, $otherId)->delete();
        $person ??= self::deleteBlock($viewerId, $otherId);
        if ($person !== null || $unknown + $kept > 0) {
            Changes::notify([$viewerId], self::OWN_TOPICS);
        }
        if ($person !== null && ! Blocks::between($viewerId, $person)) {
            self::tellOther($viewerId, $person);
        }
    }

    /** @param string $shownId as in the viewer's list @return ?string who was blocked */
    private static function deleteBlock(string $viewerId, string $shownId): ?string
    {
        return DB::transaction(function () use ($viewerId, $shownId): ?string {
            $block = Block::query()->where('blocker_id', $viewerId)
                ->where(fn ($q) => $q->where('blocked_id', $shownId)->orWhere('shown_id', $shownId))->lockForUpdate()->first();
            if ($block === null) {
                return null;
            }
            $block->delete();
            // The viewer may have blocked another earlier account of the same person, which still counts.
            KeptBlocks::restore($block->blocked_id);

            return $block->blocked_id;
        });
    }

    /**
     * The same for everyone in it: no photo, and the name from the moment of blocking. A current name or photo, or one that
     * goes away, would show who has blocked the viewer back or was suspended.
     *
     * @return array<int, array{id: string, displayName: string, photoUri: null}>
     */
    public static function list(string $viewerId): array
    {
        $unknown = DB::table('unknown_blocks')->where('blocker_id', $viewerId)->selectRaw('blocked_id, null as blocked_name, created_at');

        // People who deleted their account stay in the list as long as the block would come back with them.
        $kept = DB::table('kept_blocks')->where('blocker_id', $viewerId)->select('blocked_id', 'blocked_name', 'created_at');

        return DB::table('blocks')->where('blocker_id', $viewerId)->selectRaw('coalesce(shown_id, blocked_id) as blocked_id, blocked_name, created_at')
            ->unionAll($unknown)->unionAll($kept)
            ->orderBy('created_at')->orderBy('blocked_id')->get()
            ->map(fn ($row): array => ['id' => $row->blocked_id, 'displayName' => $row->blocked_name ?? __('safety.hidden_person'), 'photoUri' => null])->all();
    }

    /** As {@see Profiles::visibleTo()}: null when the viewer could not see this person just before blocking them. */
    private static function visibleName(string $viewerId, string $otherId): ?string
    {
        $other = User::query()->find($otherId);

        return $other === null || ! $other->hasProfile() || $other->suspended_at !== null || Blocks::between($viewerId, $otherId)
            ? null : $other->display_name;
    }

    /**
     * Separates two people in every group. The person who blocks leaves shared groups, because they cannot decide for
     * others who stays. In a group they organize they can, so there the blocked person is removed instead and the
     * organizer's other members keep their group.
     */
    private static function separate(string $viewerId, string $otherId, DateTimeInterface $at): void
    {
        $rows = Membership::query()->whereIn('user_id', [$viewerId, $otherId])->whereIn('status', ['member', 'requested', 'waitlisted'])
            ->get()->groupBy('group_id');

        foreach (Group::query()->whereKey($rows->keys())->orderBy('id')->get() as $group) {
            $mine = $rows[$group->id]->firstWhere('user_id', $viewerId);
            $theirs = $rows[$group->id]->firstWhere('user_id', $otherId);
            if ($mine === null || $theirs === null) {
                continue;
            }
            $iOrganize = $group->organizer_id === $viewerId;
            if ($mine->status === 'member' && $theirs->status === 'member') {
                $iOrganize
                    ? GroupNews::endMembership($group, $otherId, 'removed', $at)
                    : GroupNews::endMembership($group, $viewerId, 'left', $at);
            } elseif ($theirs->status === 'member') {
                GroupRules::move($mine, 'left', $at);
                // As when someone cancels: a hint to an ordinary member, who sees no requests, would only tell of the block.
                Changes::notify([$group->organizer_id], ['groups']);
            } elseif ($mine->status === 'member' && $iOrganize) {
                GroupRules::move($theirs, 'declined', $at);
                Changes::notify([$viewerId, $otherId], ['groups']);
            }
        }
        // Also when they left the group before. Nobody should be led to a place chosen by someone they blocked.
        $points = MeetingPoint::query()->where('set_by', $otherId)
            ->whereIn('group_id', Membership::query()->select('group_id')->where('user_id', $viewerId)->where('status', 'member'));
        self::removePoints($points->pluck('group_id')->all());
    }

    /** @param array<string> $groupIds */
    public static function removePoints(array $groupIds): void
    {
        MeetingPoint::query()->whereIn('group_id', $groupIds)->delete();
        foreach ($groupIds as $groupId) {
            GroupNews::tell($groupId, ['groups', 'chat']);
        }
    }

    /**
     * Only about what the other person can see appear or disappear. A hint without a change would give the block away.
     * Groups that end are told by {@see separate()}.
     */
    private static function tellOther(string $viewerId, string $otherId): void
    {
        $groupsOf = fn (string $id, array $statuses) => Membership::query()->select('group_id')->where('user_id', $id)->whereIn('status', $statuses);
        // They wait for an answer from a group that the viewer is in.
        if ($groupsOf($otherId, ['requested', 'waitlisted'])->whereIn('group_id', $groupsOf($viewerId, ['member']))->exists()) {
            Changes::notify([$otherId], ['groups']);
        }
        // The viewer once wrote in a chat they are in.
        if (Message::query()->where('sender_id', $viewerId)->whereIn('group_id', $groupsOf($otherId, ['member']))->exists()) {
            Changes::notify([$otherId], ['chat']);
        }
    }
}
