<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Concerts\OfficialLink;
use App\Domain\Concerts\Standing;
use App\Domain\Safety\ConcertReview;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Artist;
use App\Models\Concert;
use App\Support\Iso;
use App\Views\ConcertView;
use Illuminate\Support\Carbon;

/** Concerts as the website gets them. The rules are in ConcertReview. */
final class AdminConcerts
{
    /** @return array{items: list<array<string, mixed>>, page: int, pages: int, total: int} */
    public static function list(string $filter, string $text): array
    {
        $page = ConcertReview::list($filter, $text);
        $reviewed = $page->isEmpty() ? [] : Standing::reviewed()->whereIn('c.id', $page->getCollection()->modelKeys())->pluck('c.id')->flip()->all();

        return Lists::of($page, fn (Concert $c): array => self::item($c, isset($reviewed[$c->id]), (int) $c->getAttribute('open_reports')));
    }

    /** @return ?array<string, mixed> */
    public static function detail(string $id, Admin $viewer): ?array
    {
        $concert = Concert::query()->with(['venue', 'artists'])->find($id);
        if ($concert === null) {
            return null;
        }
        $target = new ReportTarget('concert', $concert->id);
        // As for reports: the newest one there is, not the time now. Without any, a time before the first possible one.
        $seen = $target->reports()->max('created_at') ?? $concert->created_at;
        $open = $target->reports()->where('status', '<>', 'closed')->count();

        return [
            ...self::item($concert, Standing::underReview($concert), $open),
            'latitude' => $concert->venue->latitude, 'longitude' => $concert->venue->longitude,
            // The same check as when a fan adds it, so nothing that could mislead a browser becomes a link.
            'officialUrl' => OfficialLink::clean($concert->official_url), 'officialUrlText' => $concert->official_url,
            'counts' => [
                'plans' => $concert->plans()->where('status', 'active')->count(),
                'groups' => $concert->groups()->where('status', '<>', 'closed')->count(),
                'reports' => $target->reports()->count(), 'openReports' => $open,
            ],
            'actions' => ConcertReview::actionsFor($concert),
            'shown' => ConcertReview::fingerprint($concert),
            'seenAt' => Iso::instant(Carbon::parse($seen)),
            'decisions' => Decisions::about([$target], $viewer),
        ];
    }

    /** @return array<string, mixed> without who added it */
    private static function item(Concert $concert, bool $isUnderReview, int $openReports): array
    {
        $venue = $concert->venue;

        return [
            'id' => $concert->id, 'name' => ConcertView::name($concert), 'artists' => $concert->artists->map(fn (Artist $a): string => $a->name)->values()->all(),
            'venue' => $venue->name, 'city' => $venue->city, 'country' => $venue->country, 'timeZone' => $venue->time_zone,
            'startsAt' => Iso::instant($concert->starts_at), 'endsAt' => Iso::instant($concert->ends_at),
            'status' => $concert->status, 'kind' => $concert->kind,
            'isChecked' => $concert->checked, 'isFromFan' => $concert->from_fan, 'isUnderReview' => $isUnderReview,
            'removedAt' => $concert->removed_at === null ? null : Iso::instant($concert->removed_at),
            'openReports' => $openReports,
        ];
    }
}
