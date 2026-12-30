<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Domain\Plans\AnswerLimits;
use App\Domain\Safety\Blocks;
use App\Models\Artist;
use App\Models\IdentityCheck;
use App\Models\User;
use App\Support\Changes;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Profiles
{
    public function __construct(private readonly Photos $photos) {}

    /** @param array<string, mixed> $input checked against {@see ProfileRules} */
    public function save(User $user, array $input): User
    {
        $isUnderage = ProfileRules::ageOn($input['birthDate'], Iso::date(now()->utc())) < config('fanvoy.minimum_age');

        // The same check runs on every edit. Refusing is returned, not thrown, because throwing would undo it.
        $saved = AnswerLimits::whileSaving($user, function () use ($user, $input, $isUnderage): ?User {
            $row = self::locked($user->id);
            if ($isUnderage || self::isRefused($row)) {
                $this->refuse($row, $isUnderage);

                return null;
            }
            $newBirthDate = $row->birth_date === null || Iso::date($row->birth_date) !== $input['birthDate'];
            $row->fill([
                'display_name' => $input['displayName'], 'birth_date' => $input['birthDate'],
                'home_city' => $input['homeCity'], 'home_country' => $input['homeCountry'],
                'languages' => array_values(array_unique($input['languages'])), 'bio' => (string) $input['bio'],
                'style' => $input['style'], 'gender' => $input['gender'],
                'profile_completed_at' => $row->profile_completed_at ?? now(), 'profile_refused_until' => null,
            ]);
            if ($newBirthDate) {
                // A check, finished or under way, was about the date given before.
                $row->verification = 'none';
                IdentityCheck::query()->where('user_id', $row->id)->where('status', 'pending')->update(['status' => 'cancelled', 'birth_date' => null]);
            }
            // Also when only the artists changed.
            $row->updated_at = now();
            $row->save();

            // An artist can disappear while the form is open. Such a choice is dropped, as in the app's sample services.
            $wanted = array_values(array_unique(array_map(strtolower(...), $input['favoriteArtistIds'])));
            $existing = Artist::query()->whereIn('id', $wanted)->sharedLock()->pluck('id')->all();
            $kept = array_values(array_intersect($wanted, $existing));
            $row->favoriteArtists()->sync(collect($kept)->mapWithKeys(fn (string $id, int $i): array => [$id => ['position' => $i]])->all());

            return $row;
        });
        if ($saved === null) {
            throw new ServiceError('underage');
        }
        Changes::notify(Audience::of($saved->id), ['profile']);

        return $saved->refresh();
    }

    /** The same `not_found` whatever the reason, so nobody learns that they were blocked. */
    public function visibleTo(User $viewer, string $id): User
    {
        $user = Str::isUuid($id) ? User::query()->with('favoriteArtists')->find($id) : null;
        if ($user === null || ! $user->hasProfile() || $user->suspended_at !== null || Blocks::between($viewer->id, $user->id)) {
            throw new ServiceError('not_found');
        }

        return $user;
    }

    /**
     * Names that only come from concerts nobody has checked, or that a moderator removed, stay out of everyone's choices.
     *
     * @return Collection<int, Artist>
     */
    public function artists(): Collection
    {
        $shows = fn () => DB::table('artist_concert')->join('concerts', 'concerts.id', '=', 'artist_concert.concert_id')
            ->whereColumn('artist_concert.artist_id', 'artists.id');

        return Artist::query()
            ->where(fn ($q) => $q->whereNotExists($shows())
                ->orWhereExists($shows()->where('concerts.checked', true)->whereNull('concerts.removed_at')))
            ->orderBy('name_plain')->get();
    }

    /** So that another birth date cannot simply be tried right after an answer under 18. */
    public static function isRefused(User $user): bool
    {
        return $user->profile_refused_until !== null && $user->profile_refused_until->isFuture();
    }

    /** Starts the wait after an answer under 18. One that is running stays as it is. Does not save the row. */
    public static function startWait(User $lockedRow): void
    {
        if (! self::isRefused($lockedRow)) {
            $lockedRow->profile_refused_until = now()->addHours(config('fanvoy.sign_in.underage_wait_hours'));
        }
    }

    /** Nothing of the form is stored, and without a profile the photo goes too. Trying again does not make it longer. */
    private function refuse(User $lockedRow, bool $isUnderage): void
    {
        if ($isUnderage) {
            self::startWait($lockedRow);
        }
        if (! $lockedRow->hasProfile()) {
            $this->photos->change($lockedRow, null);
        }
        $lockedRow->save();
    }

    /** The account's row, held until the transaction ends. Gone when the account was deleted on another device. */
    public static function locked(string $userId): User
    {
        return User::query()->lockForUpdate()->find($userId) ?? throw new ServiceError('not_signed_in');
    }
}
