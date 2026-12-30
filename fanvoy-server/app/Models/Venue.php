<?php

declare(strict_types=1);

namespace App\Models;

/**
 * @property string $id
 * @property string $name
 * @property string $city
 * @property string $country
 * @property string $time_zone
 * @property float $latitude
 * @property float $longitude
 */
class Venue extends Model
{
    protected function casts(): array
    {
        return ['latitude' => 'float', 'longitude' => 'float'];
    }
}
