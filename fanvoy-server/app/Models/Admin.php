<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Support\Carbon;

/**
 * A moderator or an owner. Separate from the app's users on purpose: no app account can become one.
 *
 * @property string $id
 * @property string $name
 * @property string $email
 * @property string $password
 * @property 'owner'|'moderator' $role
 * @property ?Carbon $deactivated_at
 * @property ?Carbon $last_seen_at
 * @property Carbon $created_at
 */
class Admin extends Authenticatable
{
    use HasUuids;

    public const array ROLES = ['owner', 'moderator'];

    protected $guarded = [];

    protected $dateFormat = 'Y-m-d H:i:s.vP';

    protected $hidden = ['password', 'remember_token'];

    protected $attributes = ['role' => 'moderator', 'deactivated_at' => null, 'last_seen_at' => null];

    protected function casts(): array
    {
        return ['password' => 'hashed', 'deactivated_at' => 'datetime', 'last_seen_at' => 'datetime'];
    }

    public function isOwner(): bool
    {
        return $this->role === 'owner';
    }
}
