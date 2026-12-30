<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * @property string $id
 * @property string $email
 * @property 'owner'|'moderator' $role
 * @property string $code_hash
 * @property ?string $invited_by
 * @property Carbon $expires_at
 * @property ?Carbon $ended_at used or withdrawn
 * @property Carbon $created_at
 * @property ?Admin $inviter
 */
class AdminInvitation extends Model
{
    protected $hidden = ['code_hash'];

    protected function casts(): array
    {
        return ['expires_at' => 'datetime', 'ended_at' => 'datetime'];
    }

    /** @return BelongsTo<Admin, $this> */
    public function inviter(): BelongsTo
    {
        return $this->belongsTo(Admin::class, 'invited_by');
    }
}
