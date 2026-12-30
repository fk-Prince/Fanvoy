<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A session of the admin website. Not a Sanctum token: those belong to phones.
 *
 * @property string $id
 * @property string $admin_id
 * @property string $token_hash
 * @property Carbon $last_used_at
 * @property Carbon $expires_at
 * @property Admin $admin
 */
class AdminToken extends Model
{
    protected $hidden = ['token_hash'];

    protected function casts(): array
    {
        return ['last_used_at' => 'datetime', 'expires_at' => 'datetime'];
    }

    /** @return BelongsTo<Admin, $this> */
    public function admin(): BelongsTo
    {
        return $this->belongsTo(Admin::class);
    }
}
