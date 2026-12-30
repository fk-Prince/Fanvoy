<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use App\Domain\Safety\Blocks;
use App\Models\Group;
use App\Models\Message;
use App\Models\MessageReaction;
use App\Support\Changes;
use App\Support\ServiceError;
use App\Views\MessageView;

/** One per person and message. They are no messages: nothing becomes unread and no phone rings. */
final class Reactions
{
    /**
     * @param  mixed  $emoji  null takes the reaction back
     * @return array<string, mixed> the message as it is now
     */
    public static function set(string $viewerId, string $groupId, string $messageId, mixed $emoji): array
    {
        $group = ChatAccess::enter($viewerId, $groupId)->group;

        return ChatAccess::writing($viewerId, $group, function (Group $group) use ($viewerId, $messageId, $emoji): array {
            ChatAccess::requireOpen($group);
            $hidden = Blocks::idsFor($viewerId);
            $message = Chat::visible($group->id, $messageId, $hidden);
            if ($emoji !== null && ! in_array($emoji, config('fanvoy.chat.reactions'), true)) {
                throw new ServiceError('invalid');
            }
            if (self::store($message->id, $viewerId, $emoji)) {
                // Not those who cannot see the message, nor those who cannot see who reacted.
                Changes::notify(array_diff(ChatAccess::memberIds($group->id), $hidden, Blocks::idsFor($message->sender_id)), ['chat']);
            }

            return MessageView::of($message->load(MessageView::relations($hidden)), $viewerId);
        });
    }

    /** Whether anything is different now. */
    private static function store(string $messageId, string $userId, ?string $emoji): bool
    {
        $mine = MessageReaction::query()->where('message_id', $messageId)->where('user_id', $userId);
        if ($emoji === null) {
            return $mine->delete() > 0;
        }
        if ($mine->value('emoji') === $emoji) {
            return false;
        }
        // Not insert or update by what was just read: the same person may tap on two phones at once.
        MessageReaction::query()->upsert([['message_id' => $messageId, 'user_id' => $userId, 'emoji' => $emoji]], ['message_id', 'user_id'], ['emoji']);

        return true;
    }
}
