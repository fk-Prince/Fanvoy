<?php

declare(strict_types=1);

namespace App\Models;

use App\Support\Iso;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One row per person and group. `history` holds the latest changes in order, see {@see self::shortened()}.
 *
 * @property string $id
 * @property string $group_id
 * @property string $user_id
 * @property string $concert_id
 * @property string $status
 * @property string $note
 * @property array<array{status: string, at: string}> $history
 * @property ?Carbon $last_read_at
 * @property int $times_requested
 * @property int $times_declined
 * @property ?Carbon $declined_at
 * @property User $user
 */
class Membership extends Model
{
    protected $attributes = ['note' => '', 'history' => '[]', 'times_requested' => 0, 'times_declined' => 0];

    protected function casts(): array
    {
        return ['history' => 'array', 'last_read_at' => 'datetime', 'declined_at' => 'datetime'];
    }

    /** Does not save. */
    public function moveTo(string $status, DateTimeInterface $at): void
    {
        $this->status = $status;
        $this->history = self::shortened([...$this->history, ['status' => $status, 'at' => Iso::instant($at)]]);
        if ($status === 'requested') {
            $this->times_requested++;
        } elseif ($status === 'declined') {
            $this->times_declined++;
            $this->declined_at = $at;
        }
    }

    /**
     * The newest entries and, however old, those that rules look for: the last removal, which is for good, and the last
     * time as a member with the change that ended it, which says how much of the chat someone could read.
     *
     * @param  array<array{status: string, at: string}>  $history
     * @return array<array{status: string, at: string}>
     */
    private static function shortened(array $history): array
    {
        $firstOfNewest = count($history) - config('fanvoy.groups.history_entries');
        if ($firstOfNewest <= 0) {
            return $history;
        }
        $last = array_flip(array_column($history, 'status'));
        $kept = [$last['removed'] ?? -1];
        if (isset($last['member'])) {
            array_push($kept, $last['member'], $last['member'] + 1);
        }

        return array_values(array_filter($history, fn (int $i): bool => $i >= $firstOfNewest || in_array($i, $kept, true), ARRAY_FILTER_USE_KEY));
    }

    /** When this membership last reached `$status`, or null if it never did. */
    public function lastChangeTo(string $status): ?Carbon
    {
        $found = collect($this->history)->last(fn (array $h): bool => $h['status'] === $status);

        return $found === null ? null : Carbon::parse($found['at']);
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<Group, $this> */
    public function group(): BelongsTo
    {
        return $this->belongsTo(Group::class);
    }
}
