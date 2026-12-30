<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Domain\Accounts\SuspensionFingerprints;
use App\Domain\Groups\GroupNews;
use App\Models\Admin;
use App\Models\Group;
use App\Models\MeetingPoint;
use App\Models\Membership;
use App\Models\Message;
use App\Models\User;
use App\Support\Changes;
use DateTimeInterface;
use Illuminate\Support\Facades\DB;

/** What moderators can do about people, messages and reports. Throws `not_allowed` when it no longer applies. */
final class Moderation
{
    public static function review(Admin $admin, ReportTarget $target, string $note): void
    {
        DB::transaction(function () use ($admin, $target, $note): void {
            $changed = $target->reports()->where('status', 'received')->update(['status' => 'reviewing']);
            ModerationLog::refuseUnless($changed > 0);
            ModerationLog::add($admin, 'review', $target->type, $target->id, $note);
        });
    }

    public static function close(Admin $admin, ReportTarget $target, string $note, DateTimeInterface $seenUntil): void
    {
        DB::transaction(function () use ($admin, $target, $note, $seenUntil): void {
            ModerationLog::refuseUnless(ModerationLog::closeReports($target, $seenUntil) > 0);
            ModerationLog::add($admin, 'close', $target->type, $target->id, $note);
        });
        if ($target->type === 'concert') {
            Changes::notify(ConcertReview::peopleOf($target->id), ['concerts', 'groups']);
        }
    }

    /** Signs the person out everywhere and takes them out of their groups. Their profile and plans stay, in case this is lifted. */
    public static function suspend(Admin $admin, User $person, string $note): void
    {
        ModerationLog::refuseUnless($person->suspended_at === null);
        $logged = false;
        PeopleLock::run([$person->id], function () use ($admin, $person, $note, &$logged): void {
            $changed = User::query()->whereKey($person->id)->whereNull('suspended_at')->update(['suspended_at' => now()]);
            ModerationLog::refuseUnless($changed > 0 || $logged);
            $person->tokens()->delete();
            $person->pushTokens()->delete();

            $rows = Membership::query()->where('user_id', $person->id)->whereIn('status', ['member', 'requested', 'waitlisted'])->get();
            foreach (Group::query()->whereKey($rows->where('status', 'member')->pluck('group_id'))->orderBy('id')->get() as $group) {
                GroupNews::endMembership($group, $person->id, 'left', now());
            }
            foreach ($rows->where('status', '<>', 'member')->pluck('concert_id')->unique() as $concertId) {
                GroupNews::cancelRequests($person->id, $concertId, now());
            }
            // Also in groups they left before.
            Blocking::removePoints(MeetingPoint::query()->where('set_by', $person->id)->pluck('group_id')->all());
            if ($changed > 0) {
                ModerationLog::add($admin, 'suspend', 'user', $person->id, $note);
            }
            $logged = true;
        });
        Changes::notify([$person->id], ['profile']);
    }

    /** For someone who deleted the account before anyone decided. A new account they made since then is suspended too. */
    public static function suspendDeleted(Admin $admin, string $label, string $note): void
    {
        DB::transaction(function () use ($admin, $label, $note): void {
            ModerationLog::refuseUnless(SuspensionFingerprints::canSuspend($label));
            SuspensionFingerprints::suspend($label);
            ModerationLog::add($admin, 'suspend_deleted', 'user', $label, $note);
        });
        // Afterwards, because this takes other locks. From here on nobody new can sign up as this person.
        foreach (SuspensionFingerprints::returned($label)->whereNull('suspended_at') as $person) {
            self::suspend($admin, $person, $note);
        }
    }

    public static function lift(Admin $admin, User $person, string $note): void
    {
        DB::transaction(function () use ($admin, $person, $note): void {
            $changed = User::query()->whereKey($person->id)->whereNotNull('suspended_at')->update(['suspended_at' => null]);
            ModerationLog::refuseUnless($changed > 0);
            // Otherwise their next sign-in with Google or Apple could still be refused for an earlier account.
            array_map(SuspensionFingerprints::forget(...), SuspensionFingerprints::labelsOf($person->id));
            ModerationLog::add($admin, 'lift', 'user', $person->id, $note);
        });
    }

    /** For someone who deleted the account while suspended: the address and sign-ins can be used for a new account again. */
    public static function liftDeleted(Admin $admin, string $label, string $note): void
    {
        DB::transaction(function () use ($admin, $label, $note): void {
            ModerationLog::refuseUnless(SuspensionFingerprints::forget($label));
            ModerationLog::add($admin, 'lift_deleted', 'user', $label, $note);
        });
    }

    /** The evidence of its reports stays. */
    public static function deleteMessage(Admin $admin, ReportTarget $target, string $note): void
    {
        DB::transaction(function () use ($admin, $target, $note): void {
            $message = $target->find();
            ModerationLog::refuseUnless($message instanceof Message && $target->reports()->exists());
            $message->delete();
            ModerationLog::add($admin, 'delete_message', 'message', $target->id, $note);
            GroupNews::tell($message->group_id, ['chat']);
        });
    }
}
