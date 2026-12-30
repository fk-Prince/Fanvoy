<?php

declare(strict_types=1);

namespace App\Views;

use App\Domain\Chat\ChatMedia;
use App\Models\Message;
use Illuminate\Support\Facades\URL;

/** The photo or video of a message, as `messageMediaSchema` in the app. */
final class MediaView
{
    /** @return array{kind: string, uri: string, posterUri: ?string, width: int, height: int, durationMs: ?int}|null */
    public static function of(Message $message, string $viewerId): ?array
    {
        if ($message->media_kind === null) {
            return null;
        }

        return [
            'kind' => $message->media_kind,
            'uri' => self::address($message, $viewerId, ChatMedia::name($message)),
            'posterUri' => $message->media_poster_path === null ? null : self::address($message, $viewerId, 'poster.jpg'),
            'width' => $message->media_width, 'height' => $message->media_height, 'durationMs' => $message->media_duration_ms,
        ];
    }

    /**
     * Names the person it was made for, because an image or video view cannot send a token, and works for one to two days.
     * It is no permission by itself: {@see ChatMedia::file()} looks again each time. The same all day, so that phones keep it.
     */
    private static function address(Message $message, string $viewerId, string $name): string
    {
        return URL::temporarySignedRoute(
            'chat-media', now()->utc()->startOfDay()->addDays(2), ['message' => $message->id, 'viewer' => $viewerId, 'file' => $name],
        );
    }
}
