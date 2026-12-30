<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use App\Domain\Safety\Blocks;
use App\Models\Group;
use App\Models\Message;
use App\Support\Changes;
use App\Support\ServiceError;
use App\Views\MessageView;

/** Any member pins for the whole group. Who did it is stored but told to nobody. */
final class Pins
{
    /** @return array<int, array<string, mixed>> pinned last comes first */
    public static function list(string $viewerId, string $groupId): array
    {
        $group = ChatAccess::enter($viewerId, $groupId)->group;
        $hidden = Blocks::idsFor($viewerId);

        return Message::query()->where('group_id', $group->id)->whereNotNull('pinned_at')->whereNotIn('sender_id', $hidden)
            ->with(MessageView::relations($hidden))->orderByDesc('pinned_at')->orderByDesc('id')->get()
            ->map(fn (Message $m): array => MessageView::of($m, $viewerId))->values()->all();
    }

    /** @return array<string, mixed> the message as it is now */
    public static function set(string $viewerId, string $groupId, string $messageId, mixed $pinned): array
    {
        // One at a time, or two people could both take the last place.
        return ChatAccess::changing($viewerId, $groupId, function (Group $group) use ($viewerId, $messageId, $pinned): array {
            $hidden = Blocks::idsFor($viewerId);
            $message = Chat::visible($group->id, $messageId, $hidden);
            if (! is_bool($pinned)) {
                throw new ServiceError('invalid');
            }
            if ($pinned !== ($message->pinned_at !== null)) {
                if ($pinned) {
                    self::requirePlace($group->id);
                }
                $message->update(['pinned_at' => $pinned ? now() : null, 'pinned_by' => $pinned ? $viewerId : null]);
                Changes::notify(array_diff(ChatAccess::memberIds($group->id), Blocks::idsFor($message->sender_id)), ['chat']);
            }

            return MessageView::of($message->load(MessageView::relations($hidden)), $viewerId);
        });
    }

    private static function requirePlace(string $groupId): void
    {
        // Also those that this person cannot see: the limit is the group's.
        if (Message::query()->where('group_id', $groupId)->whereNotNull('pinned_at')->count() >= config('fanvoy.chat.maximum_pins')) {
            throw new ServiceError('too_many_pins');
        }
    }
}
