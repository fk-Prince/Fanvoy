<?php

declare(strict_types=1);

namespace App\Models;

/**
 * @property string $id
 * @property ?string $reporter_id
 * @property string $target_type
 * @property string $target_id
 * @property string $reason
 * @property string $details
 * @property ?array<string, mixed> $evidence
 * @property string $status
 * @property ?string $media_path the photo or video of a reported message
 * @property ?string $media_poster_path the still picture of that video
 */
class Report extends Model
{
    protected $attributes = ['status' => 'received', 'details' => ''];

    protected function casts(): array
    {
        return ['evidence' => 'encrypted:array'];
    }
}
