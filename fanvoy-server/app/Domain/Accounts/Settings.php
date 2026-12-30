<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Models\User;
use App\Support\Changes;
use Illuminate\Support\Facades\DB;

final class Settings
{
    public const array NAMES = [
        'notifications' => ['requests', 'messages', 'concertChanges'],
        'privacy' => ['showHomeCity', 'showPhoto', 'showFavoriteArtists'],
    ];

    public function __construct(private readonly Photos $photos) {}

    /** @return array<string, array<string, bool>> */
    public static function of(User $user): array
    {
        $all = [];
        foreach (self::NAMES as $group => $names) {
            foreach ($names as $name) {
                $all[$group][$name] = $user->setting($group, $name);
            }
        }

        return $all;
    }

    /**
     * @param  array<string, array<string, bool>>  $input
     * @return array<string, array<string, bool>>
     */
    public function save(User $user, array $input): array
    {
        return DB::transaction(function () use ($user, $input): array {
            $row = Profiles::locked($user->id);
            $before = self::of($row);
            $row->settings = array_replace_recursive($row->settings, $input);
            $after = self::of($row);
            if ($before['privacy']['showPhoto'] && ! $after['privacy']['showPhoto']) {
                $this->photos->replaceLinks($row);
            }
            $row->save();
            if ($before['privacy'] !== $after['privacy']) {
                Changes::notify(Audience::of($row->id), ['profile']);
            }

            return $after;
        });
    }
}
