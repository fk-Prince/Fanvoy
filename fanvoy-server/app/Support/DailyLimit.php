<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** How often one person may do something in 24 hours, over all concerts. Undoing it does not give it back. */
final class DailyLimit
{
    /** Counts one more, or refuses. Call it inside the transaction of the action, so that a refused action does not count. */
    public static function count(string $userId, string $kind, int $maximum): void
    {
        self::takeTurns($userId);
        $done = fn () => DB::table('daily_actions')->where('user_id', $userId)->where('kind', $kind);
        $done()->where('created_at', '<=', Iso::instant(now()->subDay()))->delete();
        $times = $done()->orderByDesc('created_at')->limit($maximum)->pluck('created_at');
        if ($times->count() >= $maximum) {
            throw new ServiceError('too_many_attempts', ['retryAfter' => self::secondsUntil(Carbon::parse($times->last() ?? now())->addDay())]);
        }
        DB::table('daily_actions')->insert(['user_id' => $userId, 'kind' => $kind, 'created_at' => Iso::instant(now())]);
    }

    /** Forgets what no longer counts. Runs from routes/console.php. */
    public static function erase(): void
    {
        DB::table('daily_actions')->where('created_at', '<=', Iso::instant(now()->subDay()))->delete();
    }

    /**
     * What one person does for two concerts at once must not both take the last place under a limit. After the concert lock.
     *
     * Someone can be suspended while their request is on its way, after RequireAccount let it in. The suspension writes this
     * row, so it is either seen here, or waits and then finds everything this request made.
     */
    public static function takeTurns(string $userId): void
    {
        $row = DB::table('users')->where('id', $userId)->lock('for no key update')->first(['suspended_at']);
        if ($row === null || $row->suspended_at !== null) {
            throw new ServiceError($row === null ? 'not_signed_in' : 'account_suspended');
        }
    }

    public static function secondsUntil(Carbon $moment): int
    {
        return max(1, (int) ceil(now()->diffInSeconds($moment)));
    }
}
