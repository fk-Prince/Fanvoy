<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Concerts\Standing;
use App\Domain\Safety\ReportQueue;
use App\Models\User;
use App\Support\Iso;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/** The numbers on the first page. Counting goes through whole tables, so it happens about once a minute for everyone together. */
final class Overview
{
    private const string KEY = 'admin:overview';

    private const int DAYS = 30;

    /** @return array<string, mixed> */
    public static function get(): array
    {
        return [
            ...Cache::remember(self::KEY, config('fanvoy.admin.statistics_seconds'), fn (): array => [
                'counts' => self::counts(), 'reports' => self::reports(), 'days' => self::days(),
            ]),
            // These have names in them, so they are not kept anywhere.
            'latestReports' => array_map(ReportViews::item(...), ReportQueue::latest('received', 5)),
            'health' => Health::get(),
        ];
    }

    /** After a decision, so that whoever made it does not see the old numbers. */
    public static function forget(): void
    {
        Cache::forget(self::KEY);
    }

    /** @return array<string, int> */
    private static function counts(): array
    {
        $week = Iso::instant(now()->subDays(7));
        $now = Iso::instant(now());
        $upcoming = fn (): Builder => DB::table('concerts')->whereNull('removed_at')->where('status', '<>', 'cancelled')->where('ends_at', '>', $now);

        return [
            'people' => DB::table('users')->count(),
            'newPeople7d' => DB::table('users')->where('created_at', '>', $week)->count(),
            'activePeople7d' => DB::table('personal_access_tokens')->where('tokenable_type', (new User)->getMorphClass())->where('last_used_at', '>', $week)->distinct()->count('tokenable_id'),
            'suspended' => DB::table('users')->whereNotNull('suspended_at')->count(),
            'concertsUpcoming' => $upcoming()->count(),
            'concertsUnderReview' => $upcoming()->whereIn('id', Standing::reviewed())->count(),
            'concertsUnchecked' => $upcoming()->where('checked', false)->count(),
            'groupsActive' => DB::table('groups')->where('status', '<>', 'closed')->whereIn('concert_id', $upcoming()->select('id'))->count(),
            'messages7d' => DB::table('messages')->where('sent_at', '>', $week)->count(),
        ];
    }

    /** @return array{received: int, reviewing: int, closed: int, oldestOpenAt: ?string} */
    private static function reports(): array
    {
        $oldest = DB::table('reports')->where('status', '<>', 'closed')->min('created_at');

        return [...ReportQueue::counts(), 'oldestOpenAt' => $oldest === null ? null : Iso::instant(Carbon::parse($oldest))];
    }

    /** @return list<array{date: string, newPeople: int, newGroups: int, messages: int, reports: int}> */
    private static function days(): array
    {
        $first = now()->utc()->startOfDay()->subDays(self::DAYS - 1);
        $perDay = fn (string $table, string $column): array => DB::table($table)->where($column, '>=', Iso::instant($first))
            ->selectRaw("to_char({$column} at time zone 'UTC', 'YYYY-MM-DD') as day, count(*) as total")->groupBy('day')->pluck('total', 'day')->all();
        $found = ['newPeople' => $perDay('users', 'created_at'), 'newGroups' => $perDay('groups', 'created_at'), 'messages' => $perDay('messages', 'sent_at'), 'reports' => $perDay('reports', 'created_at')];

        return array_map(function (int $i) use ($first, $found): array {
            $day = Iso::date($first->copy()->addDays($i));

            return ['date' => $day, ...array_map(fn (array $totals): int => (int) ($totals[$day] ?? 0), $found)];
        }, range(0, self::DAYS - 1));
    }
}
