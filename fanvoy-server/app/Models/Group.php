<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * @property string $id
 * @property string $concert_id
 * @property string $name
 * @property string $organizer_id
 * @property int $maximum_members
 * @property string $status
 * @property Concert $concert
 */
class Group extends Model
{
    protected function casts(): array
    {
        return ['maximum_members' => 'integer'];
    }

    /** @return BelongsTo<Concert, $this> */
    public function concert(): BelongsTo
    {
        return $this->belongsTo(Concert::class);
    }

    /** @return HasMany<Membership, $this> */
    public function memberships(): HasMany
    {
        return $this->hasMany(Membership::class);
    }

    /** @return HasOne<MeetingPoint, $this> */
    public function meetingPoint(): HasOne
    {
        return $this->hasOne(MeetingPoint::class);
    }
}
