<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Support\Iso;
use App\Support\MediaFiles;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/** Whether the parts of the server work. Every part answers fast, and one that fails only says that it did. */
final class Health
{
    private const string KEY = 'admin:health';

    private const string HEARTBEAT = 'scheduler:last-run';

    private const int SCHEDULER_LATE_MINUTES = 3;

    /** @return array<string, mixed> */
    public static function get(): array
    {
        // Without a cache it is looked at each time. That must not fail either.
        return rescue(fn (): array => Cache::remember(self::KEY, config('fanvoy.admin.health_seconds'), self::look(...)), self::look(...), false);
    }

    /** Runs every minute from routes/console.php. */
    public static function beat(): void
    {
        Cache::put(self::HEARTBEAT, Iso::instant(now()), now()->addDays(30));
    }

    /** @return array<string, mixed> */
    private static function look(): array
    {
        $lastRun = self::part(fn (): ?string => Cache::get(self::HEARTBEAT), null);

        return [
            'database' => self::part(fn (): bool => DB::selectOne('select 1 as ok')->ok === 1, false),
            'live' => self::part(self::live(...), false),
            'queue' => [
                'waiting' => self::part(fn (): int => DB::table(config('queue.connections.database.table'))->count(), null),
                'failed' => self::part(fn (): int => DB::table(config('queue.failed.table'))->count(), null),
            ],
            'scheduler' => ['lastRunAt' => $lastRun, 'ok' => $lastRun !== null && Carbon::parse($lastRun)->gt(now()->subMinutes(self::SCHEDULER_LATE_MINUTES))],
            'storage' => self::part(MediaFiles::health(...), ['mode' => 'local', 'ok' => false, 'waitingFiles' => 0, 'freeBytes' => null]),
            'errors24h' => self::part(fn (): ?int => LoggedErrors::inOneDay(), null),
        ];
    }

    /** Only whether something listens where live updates are sent. */
    private static function live(): bool
    {
        if (config('broadcasting.default') !== 'reverb') {
            return false;
        }
        $options = config('broadcasting.connections.reverb.options');
        $connection = @fsockopen((string) $options['host'], (int) $options['port'], timeout: 0.5);

        return $connection !== false && fclose($connection);
    }

    private static function part(Closure $look, mixed $whenItFails): mixed
    {
        return rescue($look, $whenItFails, false);
    }
}
