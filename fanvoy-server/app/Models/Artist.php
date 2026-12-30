<?php

declare(strict_types=1);

namespace App\Models;

use App\Support\Plain;
use Illuminate\Support\Str;

/**
 * @property string $id
 * @property string $name
 * @property string $name_plain
 * @property array<string> $genres
 */
class Artist extends Model
{
    protected $attributes = ['genres' => '[]'];

    protected function casts(): array
    {
        return ['genres' => 'array'];
    }

    protected static function booted(): void
    {
        static::saving(fn (Artist $a) => $a->name_plain = self::key($a->name));
    }

    public static function key(string $name): string
    {
        return Str::squish(Plain::text($name));
    }
}
