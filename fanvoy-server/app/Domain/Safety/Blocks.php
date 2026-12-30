<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Models\Block;

/** Blocks count in both directions, whoever made them. */
final class Blocks
{
    public static function between(string $a, string $b): bool
    {
        return Block::query()
            ->where(fn ($q) => $q->where('blocker_id', $a)->where('blocked_id', $b))
            ->orWhere(fn ($q) => $q->where('blocker_id', $b)->where('blocked_id', $a))
            ->exists();
    }

    /** @return array<string> everyone this person must not see, and who must not see them */
    public static function idsFor(string $userId): array
    {
        return Block::query()->where('blocker_id', $userId)->orWhere('blocked_id', $userId)->get()
            ->map(fn (Block $b): string => $b->blocker_id === $userId ? $b->blocked_id : $b->blocker_id)
            ->unique()->values()->all();
    }
}
