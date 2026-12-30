<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Support\Carbon;

/**
 * @property string $id
 * @property string $group_id
 * @property string $set_by
 * @property string $place
 * @property Carbon $at
 * @property string $note
 * @property ?float $latitude
 * @property ?float $longitude
 */
class MeetingPoint extends Model
{
    protected function casts(): array
    {
        return ['at' => 'datetime', 'latitude' => 'float', 'longitude' => 'float'];
    }
}
