<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Safety\ReportCase;
use App\Domain\Safety\ReportQueue;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\AdminInvitation;
use App\Models\ModerationAction;
use App\Models\Report;
use App\Support\Iso;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Collection;

/** The log of what moderators and owners decided. */
final class Decisions
{
    public const array ACTIONS = [
        'review', 'close', 'delete_message', 'suspend', 'suspend_deleted', 'lift', 'lift_deleted',
        'concert_confirm', 'concert_clear', 'concert_remove', 'concert_postpone', 'concert_cancel',
        'invite_admin', 'revoke_invitation', 'accept_invitation', 'deactivate_admin', 'activate_admin',
    ];

    private const int MOST = 50;

    /** @return LengthAwarePaginator<int, ModerationAction> newest first */
    public static function page(?string $adminId, ?string $action): LengthAwarePaginator
    {
        return ModerationAction::query()->when($adminId, fn ($q) => $q->where('admin_id', $adminId))->when($action, fn ($q) => $q->where('action', $action))
            ->orderByDesc('created_at')->orderByDesc('id')->paginate(20);
    }

    /**
     * The newest about any of these.
     *
     * @param  array<ReportTarget>  $targets
     * @return list<array<string, mixed>>
     */
    public static function about(array $targets, Admin $viewer): array
    {
        $found = ModerationAction::query()->where(function ($q) use ($targets): void {
            foreach ($targets as $target) {
                $q->orWhere(fn ($one) => $one->where('target_type', $target->type)->where('target_id', $target->id));
            }
        })->orderByDesc('created_at')->orderByDesc('id')->limit(self::MOST)->get();

        return self::views($found, $viewer);
    }

    /**
     * @param  Collection<int, ModerationAction>  $actions
     * @return list<array<string, mixed>>
     */
    public static function views(Collection $actions, Admin $viewer): array
    {
        $targets = $actions->map(fn (ModerationAction $a): ReportTarget => new ReportTarget($a->target_type, $a->target_id));
        $idsOf = fn (string $type): array => $targets->where('type', $type)->pluck('id')->unique()->all();
        $admins = Admin::query()->whereKey([...$actions->pluck('admin_id')->filter()->unique(), ...$idsOf('admin')])->pluck('name', 'id');
        $names = ReportQueue::names($targets->all());
        // An address is only shown to those who can see the invitations themselves.
        $invited = $viewer->isOwner() ? AdminInvitation::query()->whereKey($idsOf('invitation'))->pluck('email', 'id') : [];
        $reported = $actions->isEmpty() ? [] : Report::query()->whereIn('target_id', $targets->pluck('id')->unique())->distinct()->get(['target_type', 'target_id'])
            ->map(fn (Report $r): string => "{$r->target_type}:{$r->target_id}")->flip()->all();

        return $actions->map(function (ModerationAction $a) use ($admins, $names, $invited, $reported): array {
            $key = "{$a->target_type}:{$a->target_id}";

            return [
                'id' => $a->id,
                'admin' => isset($admins[$a->admin_id]) ? ['id' => $a->admin_id, 'name' => $admins[$a->admin_id]] : null,
                'action' => $a->action,
                'target' => ['type' => $a->target_type, 'id' => $a->target_id === '' ? ReportCase::NO_ID : $a->target_id],
                'name' => match ($a->target_type) {
                    'admin' => $admins[$a->target_id] ?? null,
                    'invitation' => $invited[$a->target_id] ?? null,
                    default => ($names[$key] ?? '') === '' ? null : $names[$key],
                },
                'note' => $a->note,
                'at' => Iso::instant($a->created_at),
                'hasReports' => isset($reported[$key]),
            ];
        })->values()->all();
    }
}
