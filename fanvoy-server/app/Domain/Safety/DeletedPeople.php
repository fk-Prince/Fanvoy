<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Models\ModerationAction;
use App\Models\Report;
use App\Support\Iso;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * What reports still say about people whose account is gone. Their id and name go at once. Their words stay for
 * `safety.keep_deleted_text_days`, so that a moderator can still decide, and are then erased, also from open reports.
 */
final class DeletedPeople
{
    private const string LABEL = 'deleted-user-';

    /** Whether a moderator still has to read a report about this person or something they made. Not one they sent themselves. */
    public static function hasOpenReports(string $userId): bool
    {
        return Report::query()->whereIn('id', DB::table('report_people')->where('person', $userId)->select('report_id'))->where('status', '<>', 'closed')->get()
            ->contains(function (Report $report) use ($userId): bool {
                $evidence = Evidence::read($report);

                return ($report->target_type === 'user' && $report->target_id === $userId) || (is_array($evidence) && ($evidence['authorId'] ?? null) === $userId);
            });
    }

    /**
     * Call inside the transaction that deletes the account, before the account itself is gone.
     * One made-up name per person: a moderator still sees which reports belong together, but not about whom.
     *
     * @return string that name
     */
    public static function anonymize(string $userId): string
    {
        $label = self::LABEL.Str::lower(Str::random(12));
        $ids = DB::table('report_people')->where('person', $userId)->pluck('report_id');
        // Locked, because someone else in the same report may be leaving at the same moment.
        foreach (Report::query()->whereKey($ids)->orderBy('id')->lockForUpdate()->get() as $report) {
            $evidence = Evidence::read($report);
            // What cannot be decrypted is left alone here. erase() removes it when its time comes.
            if (is_array($evidence)) {
                if ($report->target_type === 'user' && $report->target_id === $userId) {
                    $evidence['authorId'] ??= $userId;
                }
                self::save($report, ['evidence' => Evidence::withoutName($evidence, $userId, $label)]);
            }
        }
        DB::table('report_people')->where('person', $userId)->update(['person' => $label, 'deleted_at' => Iso::instant(now())]);
        Report::withoutTimestamps(fn () => Report::query()->where('target_type', 'user')->where('target_id', $userId)->update(['target_id' => $label]));
        ModerationAction::query()->where('target_type', 'user')->where('target_id', $userId)->update(['target_id' => $label]);

        return $label;
    }

    /** Erases everything that is due. Safe to run again, and picks up what was missed while the server was off. */
    public static function erase(): void
    {
        $due = DB::table('report_people')->where('deleted_at', '<=', Iso::instant(now()->subDays(self::days())))
            ->orderBy('report_id')->orderBy('person')->get();
        foreach ($due as $row) {
            // One report that fails must not keep the others. It is tried again next time.
            rescue(fn () => DB::transaction(function () use ($row): void {
                $report = Report::query()->lockForUpdate()->find($row->report_id);
                if ($report === null) {
                    return;
                }
                $evidence = Evidence::read($report);
                $kept = is_array($evidence) ? Evidence::withoutWords($evidence, $row->person) : null;
                if ($row->is_reporter && $report->details !== '') {
                    $kept = [...($kept ?? []), 'detailsErased' => true];
                    $report->details = '';
                }
                // The hourly cleanup removes the files once neither a report nor a message names them.
                self::save($report, ['evidence' => $kept, ...(isset($kept['media']) ? [] : ['media_path' => null, 'media_poster_path' => null])]);
                DB::table('report_people')->where('report_id', $row->report_id)->where('person', $row->person)->delete();
            }));
        }
    }

    /**
     * When the next words in each of these reports will be erased.
     *
     * @param  array<string>  $reportIds
     * @return array<string, Carbon> by report id, only where something will be
     */
    public static function erasedOn(array $reportIds): array
    {
        return DB::table('report_people')->whereIn('report_id', $reportIds)->whereNotNull('deleted_at')
            ->groupBy('report_id')->selectRaw('report_id, min(deleted_at) as deleted_at')->pluck('deleted_at', 'report_id')
            ->map(fn (string $at): Carbon => self::dueDate($at))->all();
    }

    public static function dueDate(string $deletedAt): Carbon
    {
        return Carbon::parse($deletedAt)->addDays(self::days());
    }

    public static function isLabel(?string $id): bool
    {
        return $id !== null && str_starts_with($id, self::LABEL);
    }

    private static function days(): int
    {
        return (int) config('fanvoy.safety.keep_deleted_text_days');
    }

    /** The dates of a report are part of its history and stay as they were. @param array<string, mixed> $fields */
    private static function save(Report $report, array $fields): void
    {
        Report::withoutTimestamps(fn () => $report->fill($fields)->save());
    }
}
