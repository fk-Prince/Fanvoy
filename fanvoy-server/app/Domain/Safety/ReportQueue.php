<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Models\Concert;
use App\Models\Group;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use App\Views\ConcertView;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Reports grouped by what they are about. Something counts as `received` while any of its reports is. */
final class ReportQueue
{
    public const array STATUSES = ['received', 'reviewing', 'closed'];

    private const string STATUS = "case when bool_or(status = 'received') then 'received' when bool_or(status = 'reviewing') then 'reviewing' else 'closed' end";

    /** @return LengthAwarePaginator<int, array<string, mixed>> newest first */
    public static function page(string $status): LengthAwarePaginator
    {
        $page = self::newest($status)->paginate(20)->withQueryString();

        // Only for the twenty on this page, because this looks at every report about them.
        return $page->setCollection(collect(self::items(self::targets($page->getCollection()))));
    }

    /** @return list<array<string, mixed>> the same without counting them all */
    public static function latest(string $status, int $most): array
    {
        return self::items(self::targets(self::newest($status)->limit($most)->get()));
    }

    /**
     * Everything that was reported about each of these, newest first.
     *
     * @param  array<ReportTarget>  $targets
     * @return list<array<string, mixed>> without those nobody reported
     */
    public static function items(array $targets): array
    {
        if ($targets === []) {
            return [];
        }
        $names = self::names($targets);

        return self::grouped()
            ->whereRaw('(target_type, target_id) in ('.implode(', ', array_fill(0, count($targets), '(?, ?)')).')', array_merge(...array_map(fn (ReportTarget $t): array => [$t->type, $t->id], array_values($targets))))
            ->selectRaw("count(*) as total, count(distinct reporter_id) as people, max(created_at) as newest, string_agg(distinct reason, ',') as reasons")
            ->selectRaw(self::STATUS.' as status')
            ->selectRaw('min((select min(p.deleted_at) from report_people p where p.report_id = reports.id)) as deleted_at')
            ->orderByDesc('newest')->orderBy('target_type')->orderBy('target_id')->get()
            ->map(fn ($row): array => [
                'type' => $row->target_type, 'id' => $row->target_id, 'name' => $names["{$row->target_type}:{$row->target_id}"] ?? null,
                'status' => $row->status, 'total' => (int) $row->total, 'people' => (int) $row->people, 'newest' => Carbon::parse($row->newest),
                'reasons' => explode(',', $row->reasons),
                'erasedOn' => $row->deleted_at === null ? null : DeletedPeople::dueDate($row->deleted_at),
            ])->all();
    }

    /** @return array<string, int> how many targets wait in each status */
    public static function counts(): array
    {
        $found = DB::query()->fromSub(self::grouped()->selectRaw(self::STATUS.' as status'), 'targets')
            ->selectRaw('status, count(*) as total')->groupBy('status')->pluck('total', 'status');

        return collect(self::STATUSES)->mapWithKeys(fn (string $s): array => [$s => (int) ($found[$s] ?? 0)])->all();
    }

    /**
     * What each target is called now, without any message text.
     *
     * @param  array<ReportTarget>  $targets
     * @return array<string, string> by "type:id", without those that are gone
     */
    public static function names(array $targets): array
    {
        $ids = fn (string $type): array => collect($targets)->where('type', $type)->pluck('id')->filter(fn (string $id): bool => Str::isUuid($id))->unique()->values()->all();
        $names = [];
        foreach (User::query()->whereKey($ids('user'))->get() as $user) {
            $names["user:{$user->id}"] = (string) $user->display_name;
        }
        foreach (Group::query()->whereKey($ids('group'))->get() as $group) {
            $names["group:{$group->id}"] = $group->name;
        }
        foreach (Message::query()->with('sender')->whereKey($ids('message'))->get() as $message) {
            $names["message:{$message->id}"] = (string) $message->sender->display_name;
        }
        foreach (Concert::query()->with('artists')->whereKey($ids('concert'))->get() as $concert) {
            $names["concert:{$concert->id}"] = ConcertView::name($concert);
        }

        return $names;
    }

    private static function newest(string $status): Builder
    {
        return self::grouped()->selectRaw('max(created_at) as newest')->havingRaw(self::STATUS.' = ?', [$status])
            // Closed ones are most of them, and they need not be looked at to find the others.
            ->when($status !== 'closed', fn (Builder $q) => $q->whereRaw('(target_type, target_id) in (select o.target_type, o.target_id from reports o where o.status = ?)', [$status]))
            ->orderByDesc('newest')->orderBy('target_type')->orderBy('target_id');
    }

    /** @param Collection<int, object> $rows @return array<ReportTarget> */
    private static function targets(Collection $rows): array
    {
        return $rows->map(fn ($row): ReportTarget => new ReportTarget($row->target_type, $row->target_id))->all();
    }

    private static function grouped(): Builder
    {
        return Report::query()->toBase()->select('target_type', 'target_id')->groupBy('target_type', 'target_id');
    }
}
