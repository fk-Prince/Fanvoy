<?php

declare(strict_types=1);

namespace App\Views;

use App\Models\Message;
use App\Models\MessageReaction;
use App\Models\User;
use App\Support\Iso;
use Closure;

/** Only for confirmed members of the group, and never for someone who is blocked. */
final class MessageView
{
    /**
     * What to load before `of`, for many messages at once.
     *
     * @param  array<string>  $hidden  everyone in a block with the viewer
     * @return array<int|string, string|Closure>
     */
    public static function relations(array $hidden): array
    {
        return ['sender', 'reactions' => fn ($q) => $q->whereNotIn('user_id', $hidden)->with('user')];
    }

    /** @return array<string, mixed> `reactions` is empty when they were not loaded, as for the list of chats */
    public static function of(Message $message, string $viewerId): array
    {
        return [
            'id' => $message->id, 'groupId' => $message->group_id, 'senderId' => $message->sender_id,
            'text' => $message->text, 'media' => MediaView::of($message, $viewerId),
            'sentAt' => Iso::instant($message->sent_at), 'pinnedAt' => $message->pinned_at === null ? null : Iso::instant($message->pinned_at),
            'status' => 'sent', 'createdAt' => Iso::instant($message->created_at), 'updatedAt' => Iso::instant($message->updated_at),
            // The words stay, because others answered them. The name goes, as in the list of members.
            'sender' => self::person($message->sender),
            'isMine' => $message->sender_id === $viewerId,
            'reactions' => $message->relationLoaded('reactions') ? $message->reactions->map(fn (MessageReaction $r): array => [
                'userId' => $r->user_id, 'displayName' => self::person($r->user)['displayName'],
                'emoji' => $r->emoji, 'isMine' => $r->user_id === $viewerId,
            ])->values()->all() : [],
        ];
    }

    /** @return array{id: string, displayName: string, photoUri: ?string} */
    private static function person(User $user): array
    {
        return $user->suspended_at === null ? PublicUserView::brief($user) : PublicUserView::withheldBrief($user);
    }
}
