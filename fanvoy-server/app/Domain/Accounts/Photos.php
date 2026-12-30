<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Models\User;
use App\Support\Changes;
use App\Support\MediaFiles;
use App\Support\ServiceError;
use App\Views\PhotoUrl;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Photos have random names, see {@see MediaFiles}. A file left behind by a failure is removed by {@see Cleanup}. */
final class Photos
{
    public const string FOLDER = MediaFiles::PHOTOS;

    private const int LONGEST_WAIT = 3;

    /** Any numbers that nothing else locks. */
    public const array PLACES = [7_460_686_971, 7_460_686_972];

    public function save(User $user, string $bytes): string
    {
        $jpeg = self::inTurn(fn (): string => PhotoEncoder::toJpeg($bytes));

        return DB::transaction(function () use ($user, $jpeg): string {
            $row = Profiles::locked($user->id);
            if (! $row->hasProfile() && Profiles::isRefused($row)) {
                throw new ServiceError('underage');
            }
            $path = self::newPath();
            if (! MediaFiles::put($path, $jpeg)) {
                throw new ServiceError('unknown');
            }
            $this->change($row, $path);
            $row->save();
            Changes::notify(Audience::of($row->id), ['profile']);

            return (string) PhotoUrl::of($row);
        });
    }

    public function remove(User $user): void
    {
        DB::transaction(function () use ($user): void {
            $row = Profiles::locked($user->id);
            $this->change($row, null);
            $row->save();
            Changes::notify(Audience::of($row->id), ['profile']);
        });
    }

    /** Moves the photo to a new name, so that addresses handed out before stop working. Does not save the row. */
    public function replaceLinks(User $lockedRow): void
    {
        $old = $lockedRow->photo_path;
        if ($old === null) {
            return;
        }
        $new = self::newPath();
        $isCopied = MediaFiles::copy($old, $new);
        // Nothing changes then, and the old one is deleted only after the commit. So the photo is never lost.
        if ($isCopied === false) {
            throw new ServiceError('unknown');
        }
        $this->change($lockedRow, $isCopied === null ? null : $new);
    }

    /** The file behind a signed address, or null when that address is no longer the current one. */
    public function find(string $userId, string $version): ?string
    {
        $user = Str::isUuid($userId) ? User::query()->find($userId) : null;
        if ($user?->photo_path === null || $user->suspended_at !== null || ! hash_equals(PhotoUrl::version($user->photo_path), $version)) {
            return null;
        }

        return $user->photo_path;
    }

    public static function deleteAfterCommit(?string $path): void
    {
        if ($path !== null) {
            DB::afterCommit(fn () => MediaFiles::delete([$path]));
        }
    }

    /**
     * At most two at once on the whole server, so that photos can never take all of its memory or time. The database gives
     * the place back when the transaction or the connection ends, so also when this program is stopped in the middle.
     * Never call it inside a transaction: the place would be taken until that one ends.
     */
    public static function inTurn(Closure $work): string
    {
        $waitUntil = microtime(true) + self::LONGEST_WAIT;
        do {
            $jpeg = DB::transaction(function () use ($work): ?string {
                foreach (self::PLACES as $place) {
                    if (DB::scalar('select pg_try_advisory_xact_lock(?)', [$place])) {
                        return $work();
                    }
                }

                return null;
            });
            if ($jpeg !== null) {
                return $jpeg;
            }
            usleep(200_000);
        } while (microtime(true) < $waitUntil);
        throw new ServiceError('too_many_attempts', ['retryAfter' => 10]);
    }

    /** Does not save the row, which the caller has locked. */
    public function change(User $row, ?string $path): void
    {
        self::deleteAfterCommit($row->photo_path);
        $row->photo_path = $path;
    }

    private static function newPath(): string
    {
        return self::FOLDER.'/'.Str::random(40).'.jpg';
    }
}
