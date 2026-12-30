<?php

declare(strict_types=1);

namespace App\Support;

use App\Events\Changed;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Throwable;

final class Changes
{
    /** People per broadcast. */
    private const int BATCH = 100;

    /** Up to this many people are told during the request. Telling more takes too long, so a queue worker does it. */
    private const int RIGHT_AWAY = 300;

    private const int PAUSE_SECONDS = 10;

    /**
     * Tells people's apps to ask again. Carries no content.
     *
     * Sent right after the commit and not by a queue worker: the live server is next door and takes milliseconds, while
     * a worker would make every chat message wait for its next look at the queue. When the live server does not answer,
     * the request waits a second at most (config/broadcasting.php) and the next ones skip it for a moment.
     *
     * @param  iterable<string>  $userIds
     * @param  array<'chat'|'groups'|'concerts'|'profile'|'safety'>  $topics
     */
    public static function notify(iterable $userIds, array $topics): void
    {
        $ids = array_values(array_unique([...$userIds]));
        if ($ids === []) {
            return;
        }
        DB::afterCommit(static function () use ($ids, $topics): void {
            try {
                if (Cache::has('live:paused')) {
                    return;
                }
                foreach (array_chunk($ids, self::BATCH) as $chunk) {
                    Changed::dispatch($chunk, $topics, count($ids) <= self::RIGHT_AWAY);
                }
            } catch (Throwable $error) {
                // The change is saved. A live server that is down must not turn it into a failure.
                self::pause($error);
            }
        });
    }

    private static function pause(Throwable $error): void
    {
        try {
            Cache::put('live:paused', true, self::PAUSE_SECONDS);
        } catch (Throwable) {
            // Then the next request tries the live server again.
        }
        report($error);
    }
}
