<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Models\User;
use App\Support\Iso;
use App\Views\PhotoUrl;

/** `User` of the contract, with the private facts. Only ever for that person. */
final class OwnProfileView
{
    /** @return ?array<string, mixed> null before the profile is saved */
    public static function of(User $user): ?array
    {
        if (! $user->hasProfile()) {
            return null;
        }

        return [
            'id' => $user->id,
            'displayName' => $user->display_name,
            'birthDate' => Iso::date($user->birth_date),
            'homeCity' => $user->home_city,
            'homeCountry' => $user->home_country,
            'languages' => $user->languages,
            'photoUri' => PhotoUrl::of($user),
            'bio' => $user->bio,
            'style' => $user->style,
            'favoriteArtistIds' => $user->favoriteArtists->modelKeys(),
            'gender' => $user->gender,
            'verification' => $user->verification,
            'createdAt' => Iso::instant($user->created_at),
            'updatedAt' => Iso::instant($user->updated_at),
        ];
    }
}
