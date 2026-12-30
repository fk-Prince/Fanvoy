<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use App\Models\Membership;
use App\Models\Message;
use App\Support\Iso;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

final class Unread
{
    /** The last visit or joining, whichever is later, so old messages are not new to a new member. */
    public static function since(Membership $membership): Carbon
    {
        $joined = $membership->lastChangeTo('member') ?? $membership->created_at;

        return $membership->last_read_at?->gt($joined) ? $membership->last_read_at : $joined;
    }

    /**
     * Other people's messages that this member has not seen.
     *
     * @param  array<string>  $hidden  people blocked in either direction
     * @return Builder<Message>
     */
    public static function in(Membership $membership, array $hidden): Builder
    {
        return Message::query()->where('group_id', $membership->group_id)
            ->whereNotIn('sender_id', [$membership->user_id, ...$hidden])
            // As text: Laravel would drop the milliseconds.
            ->where('sent_at', '>', Iso::instant(self::since($membership)));
    }

    /**
     * @param  iterable<Membership>  $memberships  all of one person
     * @param  array<string>  $hidden
     * @return array<string, int> group to number, groups without unread messages are left out
     */
    public static function counts(iterable $memberships, array $hidden): array
    {
        $since = [];
        $people = $hidden;
        foreach ($memberships as $membership) {
            array_push($since, $membership->group_id, Iso::instant(self::since($membership)));
            $people[] = $membership->user_id;
        }
        if ($since === []) {
            return [];
        }
        // The same as `in` for each. One query per chat put together with "union" made the database start helpers, which took
        // far longer than counting.
        $seen = implode(', ', array_fill(0, intdiv(count($since), 2), '(?::uuid, ?::timestamptz)'));
        $unread = Message::query()->toBase()->whereColumn('messages.group_id', 'seen.group_id')->whereColumn('messages.sent_at', '>', 'seen.since')
            ->whereNotIn('messages.sender_id', array_unique($people))->selectRaw('count(*) as number');

        return DB::query()->fromRaw("(values {$seen}) as seen (group_id, since)", $since)->joinLateral($unread, 'unread')
            ->where('unread.number', '>', 0)->pluck('unread.number', 'seen.group_id')->map(fn ($n): int => (int) $n)->all();
    }
}
