<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Domain\Concerts\CatalogLock;
use App\Domain\Concerts\Unused;
use App\Domain\Groups\GroupNews;
use App\Domain\Safety\DeletedPeople;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Plan;
use App\Models\User;
use App\Support\ConcertLock;
use App\Support\ServiceError;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\Log;

/** `removeAccount` of the app's `sample/auth.ts`, on rows. */
final class AccountDeletion
{
    private const int TRIES = 5;

    private const string UNDERAGE = 'underage';

    /**
     * Someone asks for it in the app. While `fanvoy.account_deletion` is off, only a person who turned out to be under 18 is
     * removed, because they must not stay. RequireAccount has already refused suspended people.
     */
    public function ask(string $userId, mixed $reason): void
    {
        if (! config('fanvoy.account_deletion') && $reason !== self::UNDERAGE) {
            throw new ServiceError($reason === null ? 'method_unavailable' : 'invalid');
        }
        $this->delete($userId, $reason === self::UNDERAGE);
    }

    /** With `$isUnderage`, signing up again has to wait as after a first profile with a birth date under 18. */
    public function delete(string $userId, bool $isUnderage = false): void
    {
        for ($try = 1; $try <= self::TRIES; $try++) {
            $locked = self::concertIds($userId);
            $done = ConcertLock::run($locked, function () use ($userId, $isUnderage, $locked): bool {
                CatalogLock::take();
                $user = User::query()->lockForUpdate()->find($userId);
                if ($user === null) {
                    return true; // Already deleted by another device.
                }
                // From here nothing new can point to this person. If another device joined something just before, start again with that locked too.
                if (array_diff(self::concertIds($userId), $locked) !== []) {
                    return false;
                }
                if ($isUnderage) {
                    self::startWait($user);
                }
                self::remove($user);

                return true;
            });
            if ($done) {
                return;
            }
        }
        throw new ServiceError('unknown');
    }

    /**
     * KeptLimits takes it from this model to the next account with the same sign-in. It cannot do that without the server's
     * secret and would stop the whole deletion. Then there is no wait, because removing someone under 18 matters more.
     */
    private static function startWait(User $user): void
    {
        if (SuspensionFingerprints::hasKey()) {
            Profiles::startWait($user);
        } else {
            Log::error('SUSPENSION_KEY is missing or too short, so someone removed for being under 18 can sign up again at once.');
        }
    }

    /** @return array<string> every concert this person has anything to do with */
    private static function concertIds(string $userId): array
    {
        return collect()
            ->merge(Plan::query()->where('user_id', $userId)->pluck('concert_id'))
            ->merge(Membership::query()->where('user_id', $userId)->pluck('concert_id'))
            ->merge(Group::query()->where('organizer_id', $userId)->pluck('concert_id'))
            ->merge(Concert::query()->where('added_by', $userId)->pluck('id'))
            ->unique()->values()->all();
    }

    private static function remove(User $user): void
    {
        $at = now();
        $mine = Membership::query()->where('user_id', $user->id)->get();
        // Leaving first passes on the organizer role and recounts each group. It also tells everyone else, after the commit.
        foreach (Group::query()->whereKey($mine->where('status', 'member')->pluck('group_id'))->orderBy('id')->get() as $group) {
            GroupNews::endMembership($group, $user->id, 'left', $at);
        }
        foreach ($mine->whereIn('status', ['requested', 'waitlisted'])->pluck('concert_id')->unique() as $concertId) {
            GroupNews::cancelRequests($user->id, $concertId, $at);
        }
        // A group still in this person's name has nobody left in it; its name and chat go with the account.
        Group::query()->where('organizer_id', $user->id)->delete();

        KeptLimits::keep($user);
        $reported = DeletedPeople::hasOpenReports($user->id);
        SuspensionFingerprints::remember($user, DeletedPeople::anonymize($user->id), $reported);
        $added = Concert::query()->with('artists')->where('added_by', $user->id)->get();
        Photos::deleteAfterCommit($user->photo_path);
        if ($user->email !== null) {
            EmailCodes::forget(EmailCodes::addressHash($user->email));
        }
        $user->tokens()->delete();
        // The database removes the rest with the row: plans, memberships, messages, meeting points, blocks, favorites,
        // push tokens and identity checks. Concerts and reports made by this person stay without the link.
        $user->delete();
        self::removeUnneeded($added);
    }

    /**
     * A concert someone else is going to stays, without the link to this person. So does one that Fanvoy has confirmed, and
     * one that a moderator removed, which is kept so that it cannot be added again.
     *
     * @param  Collection<int, Concert>  $added
     */
    private static function removeUnneeded(Collection $added): void
    {
        $gone = $added->filter(fn (Concert $c): bool => ! $c->checked && $c->removed_at === null
            && ! Plan::query()->where('concert_id', $c->id)->where('status', 'active')->exists()
            && ! Group::query()->where('concert_id', $c->id)->exists());
        if ($gone->isEmpty()) {
            return;
        }
        // Only withdrawn plans are left, and they would keep the concert from being deleted.
        Plan::query()->whereIn('concert_id', $gone->modelKeys())->delete();
        Concert::query()->whereKey($gone->modelKeys())->delete();
        Unused::drop($gone->flatMap(fn (Concert $c) => $c->artists->modelKeys())->unique()->values()->all(), $gone->pluck('venue_id')->unique()->values()->all());
    }
}
