<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Domain\Accounts\SuspensionFingerprints;
use App\Models\Block;
use App\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Blocks against people who deleted their account. Without them, deleting and signing up again would undo every block.
 * The person who blocked sees the same list before, in between and afterwards.
 */
final class KeptBlocks
{
    /**
     * Call inside the transaction that deletes the account, with its row locked and before it is gone.
     *
     * @return bool whether anyone had blocked this person
     */
    public static function keep(string $userId, string $label): bool
    {
        $rows = Block::query()->where('blocked_id', $userId)->lockForUpdate()->toBase()->get()->map(fn ($b): array => [
            'blocker_id' => $b->blocker_id, 'blocked_id' => $b->shown_id ?? $b->blocked_id, 'blocked_name' => $b->blocked_name,
            'person' => $label, 'created_at' => $b->created_at,
        ])->all();
        DB::table('kept_blocks')->insertOrIgnore($rows);

        return $rows !== [];
    }

    /** Turns kept blocks against this person's earlier accounts into real ones. Nobody is told. */
    public static function restore(string $userId): void
    {
        $kept = DB::table('kept_blocks')->whereIn('person', SuspensionFingerprints::labelsOf($userId))->where('blocker_id', '<>', $userId);
        // First the people, then their rows: in the other order, one who is deleting the account now and this would wait for each other.
        $blockers = User::query()->whereKey((clone $kept)->pluck('blocker_id'))->orderBy('id')->sharedLock()->pluck('id');
        foreach ($blockers as $blockerId) {
            // Someone may have blocked two earlier accounts. One is enough, and the other stays in the list as it is.
            $row = (clone $kept)->where('blocker_id', $blockerId)->orderBy('created_at')->orderBy('blocked_id')->lockForUpdate()->first();
            if ($row === null || Block::query()->where('blocker_id', $blockerId)->where('blocked_id', $userId)->exists()) {
                continue;
            }
            $block = new Block([
                'blocker_id' => $blockerId, 'blocked_id' => $userId, 'shown_id' => $row->blocked_id, 'blocked_name' => $row->blocked_name,
            ]);
            $block->setAttribute('created_at', $row->created_at)->save();
            self::of($blockerId, $row->blocked_id)->delete();
            // The new sign-in can belong to an account that is already in a group with them.
            DB::afterCommit(fn () => rescue(fn () => Blocking::separateNow($blockerId, $userId)));
        }
    }

    public static function of(string $blockerId, string $shownId): Builder
    {
        return DB::table('kept_blocks')->where('blocker_id', $blockerId)->where('blocked_id', $shownId);
    }

    /** Those whose person can no longer be recognized have no use any more. */
    public static function erase(): void
    {
        DB::table('kept_blocks')->whereNotExists(
            fn (Builder $q) => $q->from('suspension_fingerprints as f')->whereColumn('f.person', 'kept_blocks.person'),
        )->delete();
    }
}
