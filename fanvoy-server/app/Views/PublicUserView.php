<?php

declare(strict_types=1);

namespace App\Views;

use App\Models\Artist;
use App\Models\User;

/** What anyone else may see of a person. Fields are listed one by one, so a new private column can never slip through. */
final class PublicUserView
{
    /** @return array<string, mixed> */
    public static function of(User $user): array
    {
        $showsCity = $user->setting('privacy', 'showHomeCity');

        return [
            ...self::brief($user),
            'homeCity' => $showsCity ? (string) $user->home_city : '',
            'homeCountry' => $showsCity ? $user->home_country : null,
            'languages' => $user->languages,
            'bio' => $user->bio,
            'style' => $user->style,
            'verification' => $user->verification,
            'favoriteArtistNames' => $user->setting('privacy', 'showFavoriteArtists')
                ? $user->favoriteArtists->map(fn (Artist $a): string => $a->name)->values()->all()
                : [],
        ];
    }

    /**
     * The same fields without anything about the person. The id stays, because the organizer needs it to remove them.
     *
     * @return array<string, mixed>
     */
    public static function withheld(User $user): array
    {
        return [
            ...self::withheldBrief($user), 'homeCity' => '', 'homeCountry' => null, 'languages' => [], 'bio' => '', 'style' => null, 'verification' => 'none', 'favoriteArtistNames' => [],
        ];
    }

    /** @return array{id: string, displayName: string, photoUri: null} */
    public static function withheldBrief(User $user): array
    {
        return ['id' => $user->id, 'displayName' => __('groups.withheld_member'), 'photoUri' => null];
    }

    /** @return array{id: string, displayName: string, photoUri: ?string} */
    public static function brief(User $user): array
    {
        return [
            'id' => $user->id,
            'displayName' => (string) $user->display_name,
            'photoUri' => $user->setting('privacy', 'showPhoto') ? PhotoUrl::of($user) : null,
        ];
    }
}
