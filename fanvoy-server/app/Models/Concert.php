<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * @property string $id
 * @property ?string $title
 * @property string $venue_id
 * @property Carbon $starts_at
 * @property Carbon $ends_at
 * @property string $status
 * @property string $kind
 * @property string $official_url
 * @property ?string $added_by
 * @property bool $checked
 * @property ?Carbon $details_changed_at when the fan last changed what it says
 * @property bool $from_fan stays true after the fan who added it is gone
 * @property ?Carbon $removed_at
 * @property Venue $venue
 */
class Concert extends Model
{
    protected $attributes = ['status' => 'scheduled', 'kind' => 'single', 'checked' => true];

    protected function casts(): array
    {
        return ['starts_at' => 'datetime', 'ends_at' => 'datetime', 'removed_at' => 'datetime', 'checked' => 'boolean', 'from_fan' => 'boolean', 'details_changed_at' => 'datetime'];
    }

    protected static function booted(): void
    {
        static::creating(function (Concert $concert): void {
            $given = $concert->getAttributes();
            $concert->from_fan = $given['from_fan'] ?? (($given['added_by'] ?? null) !== null || ! $given['checked']);
        });
    }

    /** @return BelongsTo<Venue, $this> */
    public function venue(): BelongsTo
    {
        return $this->belongsTo(Venue::class);
    }

    /** @return BelongsToMany<Artist, $this> */
    public function artists(): BelongsToMany
    {
        return $this->belongsToMany(Artist::class)->withPivot('position')->orderByPivot('position');
    }

    /** @return HasMany<Plan, $this> */
    public function plans(): HasMany
    {
        return $this->hasMany(Plan::class);
    }

    /** @return HasMany<Group, $this> */
    public function groups(): HasMany
    {
        return $this->hasMany(Group::class);
    }
}
