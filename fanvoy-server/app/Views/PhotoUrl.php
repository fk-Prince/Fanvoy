<?php

declare(strict_types=1);

namespace App\Views;

use App\Models\User;
use Illuminate\Support\Facades\URL;

final class PhotoUrl
{
    /**
     * Signed, so photos cannot be guessed or listed, and running out, so an old link stops working.
     * The end is rounded to a day: the address stays the same for a while and phones can keep the picture.
     */
    public static function of(User $user): ?string
    {
        if ($user->photo_path === null) {
            return null;
        }

        return URL::temporarySignedRoute(
            'photo', now()->utc()->startOfDay()->addDays(7), ['user' => $user->id, 'version' => self::version($user->photo_path)],
        );
    }

    /** Changes with every photo, so an address only ever shows the picture it was made for. */
    public static function version(string $path): string
    {
        return substr(hash('sha256', $path), 0, 12);
    }
}
