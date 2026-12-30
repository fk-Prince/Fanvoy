<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * @property string $id
 * @property string $user_id
 * @property string $concert_id
 * @property string $status
 * @property string $ticket_status
 * @property ?string $ticket_section
 * @property string $origin_city
 * @property ?string $origin_country
 * @property Carbon $arrival_date
 * @property Carbon $departure_date
 * @property ?int $budget_minor
 * @property ?string $budget_currency
 * @property array<string> $needs
 * @property ?string $room_type
 * @property ?string $room_gender
 * @property int $age_min
 * @property int $age_max
 * @property User $user
 */
class Plan extends Model
{
    protected $attributes = ['status' => 'active'];

    protected function casts(): array
    {
        return [
            'arrival_date' => 'date:Y-m-d', 'departure_date' => 'date:Y-m-d', 'needs' => 'array',
            'budget_minor' => 'integer', 'age_min' => 'integer', 'age_max' => 'integer',
        ];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<Concert, $this> */
    public function concert(): BelongsTo
    {
        return $this->belongsTo(Concert::class);
    }
}
