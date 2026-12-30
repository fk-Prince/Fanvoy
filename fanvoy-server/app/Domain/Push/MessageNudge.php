<?php

declare(strict_types=1);

namespace App\Domain\Push;

use Illuminate\Support\Facades\Cache;

/** One notification about a chat is enough until the person has looked, or some minutes have passed. */
final class MessageNudge
{
    private const int MINUTES = 5;

    /** True when this message may notify the person. Stays true for the same message, so a failed attempt can be repeated. */
    public static function claim(string $groupId, string $userId, string $messageId): bool
    {
        $key = self::key($groupId, $userId);

        return Cache::add($key, $messageId, now()->addMinutes(self::MINUTES)) || Cache::get($key) === $messageId;
    }

    public static function read(string $groupId, string $userId): void
    {
        Cache::forget(self::key($groupId, $userId));
    }

    private static function key(string $groupId, string $userId): string
    {
        return "push:message:{$groupId}:{$userId}";
    }
}
