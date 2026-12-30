<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Support\Carbon;

/**
 * @property string $id
 * @property string $user_id
 * @property string $provider
 * @property string $reference
 * @property string $status
 * @property ?Carbon $birth_date
 */
class IdentityCheck extends Model
{
    protected function casts(): array
    {
        return ['birth_date' => 'date:Y-m-d'];
    }
}
