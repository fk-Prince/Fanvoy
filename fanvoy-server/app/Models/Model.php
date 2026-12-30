<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model as Eloquent;

/** Ids are UUIDs, times keep milliseconds, and nothing is mass-assignable from a request because controllers never pass one. */
abstract class Model extends Eloquent
{
    use HasUuids;

    protected $guarded = [];

    protected $dateFormat = 'Y-m-d H:i:s.vP';
}
