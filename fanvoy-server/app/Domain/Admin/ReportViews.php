<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Safety\DeletedPeople;
use App\Domain\Safety\Evidence;
use App\Domain\Safety\ReportCase;
use App\Domain\Safety\ReportMedia;
use App\Domain\Safety\ReportQueue;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Report;
use App\Support\Iso;
use Illuminate\Support\Carbon;

/** Reports as the website gets them. Fields are listed one by one, so nothing new in the evidence can slip through. */
final class ReportViews
{
    /** @param array<string, mixed> $item from {@see ReportQueue} @return array<string, mixed> */
    public static function item(array $item): array
    {
        return [
            'type' => $item['type'], 'id' => $item['id'] === '' ? ReportCase::NO_ID : $item['id'],
            'name' => ($item['name'] ?? '') === '' ? null : $item['name'],
            'status' => $item['status'], 'total' => $item['total'], 'people' => $item['people'], 'reasons' => $item['reasons'],
            'newestAt' => Iso::instant($item['newest']), 'erasedOn' => self::time($item['erasedOn']),
        ];
    }

    /** @return array<string, mixed> */
    public static function detail(ReportCase $case, Admin $viewer): array
    {
        $target = $case->target;
        // Before anything is read. The newest one there is, and not the time now: a report that is stored at this moment can
        // carry an earlier time, and would then be closed although nobody saw it.
        $seen = $target->reports()->max('created_at');
        $people = $case->people();
        $page = $target->reports()->orderByDesc('created_at')->orderByDesc('id')->paginate(20);
        $erasedOn = DeletedPeople::erasedOn($page->pluck('id')->all());
        $item = self::item(ReportQueue::items([$target])[0]);

        return [
            'type' => $item['type'], 'id' => $item['id'], 'name' => $item['name'], 'status' => $item['status'],
            'people' => array_values(array_map(fn (array $p): array => [
                'id' => $p['id'], 'name' => $p['name'], 'isDeleted' => $p['user'] === null, 'isSuspended' => $p['suspended'],
                'action' => $p['action'], 'hasReports' => $target->type === 'user' || $p['reported'],
            ], $people)),
            'photo' => $case->photo(),
            'actions' => $case->actions(),
            'decisions' => Decisions::about([$target, ...array_map(fn (string $id): ReportTarget => new ReportTarget('user', $id), array_map(strval(...), array_keys($people)))], $viewer),
            'seenAt' => Iso::instant(Carbon::parse($seen)),
            'reports' => Lists::of($page, fn (Report $r): array => self::report($r, $people, $erasedOn[$r->id] ?? null)),
        ];
    }

    /** @param array<string, mixed> $people */
    private static function report(Report $report, array $people, ?Carbon $erasedOn): array
    {
        $evidence = Evidence::read($report);
        $personId = $report->target_type === 'user' ? $report->target_id : (is_array($evidence) ? $evidence['authorId'] ?? null : null);

        return [
            'id' => $report->id, 'reason' => $report->reason, 'details' => $report->details,
            'detailsErased' => is_array($evidence) && isset($evidence['detailsErased']),
            'status' => $report->status, 'createdAt' => Iso::instant($report->created_at), 'erasedOn' => self::time($erasedOn),
            'personId' => isset($people[(string) $personId]) ? $personId : null,
            'evidence' => ! is_array($evidence) || array_keys($evidence) === ['detailsErased'] ? null : self::evidence($evidence),
            'evidenceUnreadable' => $evidence === false,
            'media' => self::media($report),
        ];
    }

    /** @param array<string, mixed> $evidence @return array<string, mixed> without who the reporter is */
    private static function evidence(array $evidence): array
    {
        $text = fn (string $field): ?string => ($evidence[$field] ?? '') === '' ? null : (string) $evidence[$field];

        return [
            'isErased' => isset($evidence['erased']),
            'name' => $text('name'), 'about' => $text('about'), 'age' => $evidence['age'] ?? null,
            'city' => $text('city'), 'country' => $text('country'),
            'groupName' => $text('groupName'), 'organizer' => $text('organizer'), 'members' => $evidence['members'] ?? null,
            'concert' => $text('concert'), 'venue' => $text('venue'), 'startsAt' => $text('startsAt'), 'link' => $text('link'),
            'messages' => array_values(array_map(fn (array $line): array => [
                'from' => (string) $line['from'], 'text' => (string) $line['text'], 'at' => (string) $line['at'],
                'isReported' => (bool) $line['reported'],
                'media' => $line['media'] ?? null, 'isErased' => isset($line['erased']),
            ], $evidence['messages'] ?? [])),
        ];
    }

    /** @return array{kind: string, hasFile: bool, hasStill: bool}|null */
    private static function media(Report $report): ?array
    {
        $media = ReportMedia::of($report);
        $still = ReportMedia::still($report);

        // Only videos have a still picture.
        return $media === null && $still === null ? null
            : ['kind' => $media['kind'] ?? 'video', 'hasFile' => $media !== null, 'hasStill' => $still !== null];
    }

    private static function time(?Carbon $at): ?string
    {
        return $at === null ? null : Iso::instant($at);
    }
}
