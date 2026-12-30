<?php

declare(strict_types=1);

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\HasApiTokens;

/**
 * An account and, once saved, its profile.
 *
 * @property string $id
 * @property ?string $email
 * @property ?string $password the hash, see App\Domain\Accounts\Passwords
 * @property ?Carbon $suspended_at
 * @property ?Carbon $profile_completed_at
 * @property ?Carbon $profile_refused_until
 * @property ?string $display_name
 * @property ?Carbon $birth_date
 * @property ?string $home_city
 * @property ?string $home_country
 * @property array<string> $languages
 * @property string $bio
 * @property ?string $style
 * @property ?string $gender
 * @property string $verification
 * @property ?string $photo_path
 * @property array<string, mixed> $settings
 * @property Carbon $created_at
 * @property Carbon $updated_at
 */
class User extends Authenticatable
{
    use HasApiTokens;

    /** @use HasFactory<UserFactory> */
    use HasFactory;

    use HasUuids;

    protected $guarded = [];

    protected $dateFormat = 'Y-m-d H:i:s.vP';

    /** Hidden in case one is ever turned into JSON by mistake. Answers go through App\Views. */
    protected $visible = ['id'];

    protected $hidden = ['password'];

    protected $attributes = ['languages' => '[]', 'settings' => '{}', 'bio' => '', 'verification' => 'none'];

    protected function casts(): array
    {
        return [
            'suspended_at' => 'datetime', 'profile_completed_at' => 'datetime', 'profile_refused_until' => 'datetime', 'birth_date' => 'date:Y-m-d',
            'languages' => 'array', 'settings' => 'array', 'password' => 'hashed',
        ];
    }

    public function hasProfile(): bool
    {
        return $this->profile_completed_at !== null;
    }

    /** Everything is shown and every kind of notification is on until the person decides otherwise. */
    public function setting(string $group, string $name): bool
    {
        return (bool) ($this->settings[$group][$name] ?? true);
    }

    /** @return BelongsToMany<Artist, $this> */
    public function favoriteArtists(): BelongsToMany
    {
        return $this->belongsToMany(Artist::class, 'favorite_artists')->withPivot('position')->orderByPivot('position');
    }

    /** @return HasMany<PushToken, $this> */
    public function pushTokens(): HasMany
    {
        return $this->hasMany(PushToken::class);
    }
}
