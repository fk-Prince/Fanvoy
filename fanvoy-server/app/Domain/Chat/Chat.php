<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use App\Domain\Push\MessageNudge;
use App\Domain\Push\Notifier;
use App\Domain\Safety\Blocks;
use App\Models\Group;
use App\Models\MeetingPoint;
use App\Models\Membership;
use App\Models\Message;
use App\Support\Changes;
use App\Support\Iso;
use App\Support\ServiceError;
use App\Views\ConcertView;
use App\Views\MeetingPointView;
use App\Views\MessageView;
use Closure;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Str;
use SensitiveParameter;

/** A port of `services/sample/chat.ts`. */
final class Chat
{
    private const int PAGE = 200;

    /** @return array<int, array<string, mixed>> latest activity first */
    public static function list(string $viewerId): array
    {
        $memberships = Membership::query()->where('user_id', $viewerId)->where('status', 'member')
            ->with(['group.concert.artists'])->get();
        $hidden = Blocks::idsFor($viewerId);
        $last = self::lastMessages($viewerId, $hidden);
        $unread = Unread::counts($memberships, $hidden);

        return $memberships->map(function (Membership $m) use ($viewerId, $last, $unread): array {
            $message = $last->get($m->group_id);

            return [
                'activeAt' => Iso::instant($message->sent_at ?? $m->lastChangeTo('member') ?? $m->created_at),
                'preview' => [
                    'groupId' => $m->group_id,
                    'groupName' => $m->group->name,
                    'concertName' => ConcertView::name($m->group->concert),
                    'lastMessage' => $message === null ? null : MessageView::of($message, $viewerId),
                    'unreadCount' => $unread[$m->group_id] ?? 0,
                    'readOnly' => ChatAccess::closedReason($m->group, $m->group->concert) !== null,
                ],
            ];
        })->sortBy([['activeAt', 'desc'], ['preview.groupId', 'asc']])->pluck('preview')->values()->all();
    }

    /** @return array<int, array<string, mixed>> oldest first */
    public static function messages(string $viewerId, string $groupId, mixed $before): array
    {
        $group = ChatAccess::enter($viewerId, $groupId)->group;
        $hidden = Blocks::idsFor($viewerId);
        $cursor = $before === null ? null : self::cursor($group->id, $before);

        return Message::query()->where('group_id', $group->id)->whereNotIn('sender_id', $hidden)
            ->when($cursor, fn ($q) => $q->whereRaw('(sent_at, id) < (?, ?)', [$cursor->getRawOriginal('sent_at'), $cursor->id]))
            ->with(MessageView::relations($hidden))->orderByDesc('sent_at')->orderByDesc('id')->limit(self::PAGE)->get()
            ->reverse()->map(fn (Message $m): array => MessageView::of($m, $viewerId))->values()->all();
    }

    /**
     * @param  ?Closure(): array<string, mixed>  $media  stores the photo or video and gives its columns. Only called when it is
     *                                                   needed, and before the transaction, because it takes seconds.
     * @return array<string, mixed>
     */
    public static function send(string $viewerId, string $groupId, mixed $clientId, #[SensitiveParameter] mixed $text, ?Closure $media = null): array
    {
        $group = ChatAccess::enter($viewerId, $groupId)->group;
        if (! is_string($clientId) || ! Str::isUuid($clientId)) {
            throw new ServiceError('invalid');
        }
        $id = strtolower($clientId);
        $columns = [];
        if ($media !== null && ! Message::query()->whereKey($id)->exists()) {
            ChatAccess::requireOpen($group);
            self::text($text, true);
            $columns = $media();
        }
        $isNew = false;
        try {
            return ChatAccess::writing($viewerId, $group, function (Group $group) use ($viewerId, $id, $text, $media, $columns, &$isNew): array {
                $isNew = false;
                $message = Message::query()->find($id);
                if ($message === null) {
                    ChatAccess::requireOpen($group);
                    // A moderator deleted it since the first look, so its file was not stored again. Sending again does that.
                    if ($media !== null && $columns === []) {
                        throw new ServiceError('unknown');
                    }
                    $now = now()->format((new Message)->getDateFormat());
                    // The same message may be on its way twice. The second one waits here and then finds the first.
                    $isNew = Message::query()->insertOrIgnore([
                        'id' => $id, 'group_id' => $group->id, 'sender_id' => $viewerId, 'text' => self::text($text, $media !== null),
                        'sent_at' => $now, 'created_at' => $now, 'updated_at' => $now, ...$columns,
                    ]) === 1;
                    $message = Message::query()->findOrFail($id);
                    if ($isNew) {
                        Changes::notify(array_diff(ChatAccess::memberIds($group->id), Blocks::idsFor($viewerId)), ['chat']);
                        Notifier::messageSent($message);
                    }
                }
                if ($message->group_id !== $group->id || $message->sender_id !== $viewerId) {
                    throw new ServiceError('invalid');
                }

                return MessageView::of($message->load(MessageView::relations(Blocks::idsFor($viewerId))), $viewerId);
            });
        } finally {
            // After an insert the message may be stored whatever failed then. A file that nothing names is cleaned up later.
            if ($columns !== [] && ! $isNew) {
                ChatMedia::discard($columns);
            }
        }
    }

    /** The app marks as read whenever it hears of a change, so this only writes and tells when something was unread. */
    public static function markRead(string $viewerId, string $groupId): void
    {
        $membership = ChatAccess::enter($viewerId, $groupId);
        $newest = Unread::in($membership, Blocks::idsFor($viewerId))->max('sent_at');
        if ($newest === null) {
            return;
        }
        // Only this column: saving the whole row could undo a removal that happens right now.
        $moved = Membership::query()->toBase()->where('id', $membership->id)->where('status', 'member')
            ->where(fn ($q) => $q->whereNull('last_read_at')->orWhere('last_read_at', '<', $newest))
            ->update(['last_read_at' => $newest]);
        if ($moved === 1) {
            MessageNudge::read($membership->group_id, $viewerId);
            Changes::notify([$viewerId], ['chat']);
        }
    }

    /**
     * @param  array<mixed>  $input
     * @return array<string, mixed>
     */
    public static function setMeetingPoint(string $viewerId, string $groupId, #[SensitiveParameter] array $input): array
    {
        return ChatAccess::changing($viewerId, $groupId, function (Group $group) use ($viewerId, $input): array {
            $point = MeetingPoint::query()->firstOrNew(['group_id' => $group->id]);
            // Also when nothing differs: someone confirmed the point just now.
            $point->fill([...MeetingPointInput::parse($input), 'set_by' => $viewerId])->touch();
            self::tellMembers($group);

            return MeetingPointView::of($point);
        });
    }

    public static function clearMeetingPoint(string $viewerId, string $groupId): void
    {
        ChatAccess::changing($viewerId, $groupId, function (Group $group): void {
            if (MeetingPoint::query()->where('group_id', $group->id)->delete() > 0) {
                self::tellMembers($group);
            }
        });
    }

    /**
     * A message of this chat that the viewer can see. Any other does not exist for them.
     *
     * @param  array<string>  $hidden  everyone in a block with the viewer
     */
    public static function visible(string $groupId, string $messageId, array $hidden): Message
    {
        return Message::query()->where('group_id', $groupId)->whereNotIn('sender_id', $hidden)->find($messageId)
            ?? throw new ServiceError('not_found');
    }

    /** A photo or video needs no words. */
    private static function text(#[SensitiveParameter] mixed $text, bool $hasMedia): string
    {
        return $hasMedia ? Text::clean($text ?? '', 0, 2000) : Text::clean($text, 1, 2000);
    }

    private static function cursor(string $groupId, mixed $before): Message
    {
        $message = is_string($before) && Str::isUuid($before)
            ? Message::query()->where('group_id', $groupId)->find($before) : null;

        return $message ?? throw new ServiceError('invalid');
    }

    private static function tellMembers(Group $group): void
    {
        Changes::notify(ChatAccess::memberIds($group->id), ['chat', 'groups']);
    }

    /**
     * The newest visible message of every chat this person is in, in one query.
     *
     * @param  array<string>  $hidden
     * @return Collection<string, Message>
     */
    private static function lastMessages(string $viewerId, array $hidden): Collection
    {
        $newest = Message::query()->whereColumn('messages.group_id', 'memberships.group_id')->whereNotIn('sender_id', $hidden)
            ->orderByDesc('sent_at')->orderByDesc('id')->limit(1);

        return Message::query()->fromSub(
            Membership::query()->toBase()->joinLateral($newest, 'newest')->select('newest.*')
                ->where('memberships.user_id', $viewerId)->where('memberships.status', 'member'),
            'messages',
        )->with('sender')->get()->keyBy('group_id');
    }
}
