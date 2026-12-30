<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Domain\Safety\ReportQueue;
use App\Domain\Safety\ReportTarget;
use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Models\ModerationAction;
use App\Models\Report;
use Illuminate\Contracts\View\View;

final class LogController extends Controller
{
    public function index(): View
    {
        $actions = ModerationAction::query()->orderByDesc('created_at')->orderByDesc('id')->paginate(30);
        $targets = $actions->getCollection()->map(fn (ModerationAction $a): ReportTarget => new ReportTarget($a->target_type, $a->target_id));

        $admins = Admin::query()->pluck('name', 'id');

        return view('admin.log', [
            'decisions' => $actions,
            'admins' => $admins,
            'names' => [
                ...ReportQueue::names($targets->all()),
                // About admins themselves, decided on the website.
                ...$admins->mapWithKeys(fn (string $name, string $id): array => ["admin:{$id}" => $name]),
                ...$targets->where('type', 'invitation')->mapWithKeys(fn (ReportTarget $t): array => ["invitation:{$t->id}" => __('admin.types.invitation')]),
            ],
            // A person can be suspended for a message, and then has no reports of their own to link to.
            'reported' => Report::query()->whereIn('target_id', $targets->pluck('id'))->distinct()->get(['target_type', 'target_id'])
                ->map(fn (Report $r): string => "{$r->target_type}:{$r->target_id}")->flip()->all(),
        ]);
    }
}
