<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Models\Admin;
use App\Models\ModerationAction;
use App\Support\ServiceError;
use DateTimeInterface;

/** Every decision ends here, in the same transaction as the decision itself. */
final class ModerationLog
{
    /** @param ?Admin $admin null for a command on the server */
    public static function add(?Admin $admin, string $action, string $targetType, string $targetId, string $note): void
    {
        ModerationAction::query()->create([
            'admin_id' => $admin?->id, 'action' => $action, 'target_type' => $targetType, 'target_id' => $targetId, 'note' => $note,
        ]);
    }

    /** Closes what the moderator had in front of them. A report that came in meanwhile stays open. */
    public static function closeReports(ReportTarget $target, DateTimeInterface $seenUntil): int
    {
        // As text, because the query builder would cut a date off at the second.
        return $target->reports()->where('status', '<>', 'closed')->where('created_at', '<=', $seenUntil->format('Y-m-d H:i:s.uP'))
            ->update(['status' => 'closed']);
    }

    /** For a decision someone else already took, or that no longer fits. */
    public static function refuseUnless(bool $possible): void
    {
        if (! $possible) {
            throw new ServiceError('not_allowed');
        }
    }
}
