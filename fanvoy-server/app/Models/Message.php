<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * @property string $id
 * @property string $group_id
 * @property string $sender_id
 * @property string $text
 * @property Carbon $sent_at
 * @property 'photo'|'video'|null $media_kind
 * @property ?string $media_path
 * @property ?string $media_poster_path
 * @property ?int $media_width
 * @property ?int $media_height
 * @property ?int $media_duration_ms
 * @property ?Carbon $pinned_at
 * @property ?string $pinned_by
 * @property User $sender
 * @property Collection<int, MessageReaction> $reactions
 */
class Message extends Model
{
    protected function casts(): array
    {
        return ['sent_at' => 'datetime', 'pinned_at' => 'datetime'];
    }

    /** @return BelongsTo<User, $this> */
    public function sender(): BelongsTo
    {
        return $this->belongsTo(User::class, 'sender_id');
    }

    /** @return HasMany<MessageReaction, $this> oldest first */
    public function reactions(): HasMany
    {
        return $this->hasMany(MessageReaction::class)->orderBy('created_at')->orderBy('id');
    }
}
