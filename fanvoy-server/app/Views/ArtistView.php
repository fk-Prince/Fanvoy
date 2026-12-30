<?php

declare(strict_types=1);

namespace App\Views;

use App\Models\Artist;
use App\Support\Iso;

final class ArtistView
{
    /** @return array<string, mixed> */
    public static function of(Artist $artist): array
    {
        return [
            'id' => $artist->id, 'name' => $artist->name, 'genres' => $artist->genres,
            'createdAt' => Iso::instant($artist->created_at), 'updatedAt' => Iso::instant($artist->updated_at),
        ];
    }
}
