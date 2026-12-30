<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Domain\Chat\ChatMedia;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use App\Support\Iso;
use App\Support\MediaFiles;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\PersonalAccessToken;

/** Removes what no longer has a use. Runs from routes/console.php. */
final class Cleanup
{
    public function __construct(private readonly AccountDeletion $deletion) {}

    public function run(): void
    {
        self::emptyCache();
        $this->deleteWithoutProfile();
        KeptLimits::erase();
        DB::table('email_codes')->where('expires_at', '<', Iso::instant(now()))->delete();
        PersonalAccessToken::query()->where('expires_at', '<', Iso::instant(now()))->delete();

        MediaFiles::deleteUnneeded(self::named(...));
    }

    /**
     * Those of the given files that the database still names. Whoever cannot get an answer must keep them all.
     *
     * @param  array<string>  $paths
     * @return array<string>
     */
    public static function named(string $folder, array $paths): array
    {
        return match ($folder) {
            Photos::FOLDER => User::query()->whereIn('photo_path', $paths)->pluck('photo_path')->all(),
            // A report names the same files as its message, and keeps them when the message is gone. Messages are asked first and
            // reports last: in the other order, one reported and deleted between the two questions would seem to be named by neither.
            ChatMedia::FOLDER => [
                ...Message::query()->whereIn('media_path', $paths)->pluck('media_path')->all(),
                ...Message::query()->whereIn('media_poster_path', $paths)->pluck('media_poster_path')->all(),
                ...Report::query()->whereIn('media_path', $paths)->pluck('media_path')->all(),
                ...Report::query()->whereIn('media_poster_path', $paths)->pluck('media_poster_path')->all(),
            ],
            default => [],
        };
    }

    /** The framework only removes what runs out when the same key is asked for again, which for most limits is never. */
    private static function emptyCache(): void
    {
        $store = config('cache.stores.'.config('cache.default'));
        if ($store['driver'] !== 'database') {
            return;
        }
        foreach ([$store['table'], $store['lock_table'] ?? 'cache_locks'] as $table) {
            DB::connection($store['connection'] ?? null)->table($table)->where('expiration', '<', now()->getTimestamp())->delete();
        }
    }

    /** People who signed in once and never finished. Not suspended ones: their suspension must stay. */
    private function deleteWithoutProfile(): void
    {
        $before = Iso::instant(now()->subDays(config('fanvoy.sign_in.keep_without_profile_days')));
        $unfinished = fn () => User::query()->whereNull('profile_completed_at')->whereNull('suspended_at')->where('created_at', '<', $before)
            ->whereDoesntHave('tokens', fn ($q) => $q->where('created_at', '>=', $before));
        foreach ($unfinished()->pluck('id') as $id) {
            // One that fails must not keep the others. Locked and looked at again, because it may be finished at this moment.
            rescue(fn () => DB::transaction(function () use ($unfinished, $id): void {
                if ($unfinished()->whereKey($id)->lockForUpdate()->first() !== null) {
                    $this->deletion->delete($id);
                }
            }));
        }
    }
}
