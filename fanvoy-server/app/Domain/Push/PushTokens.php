<?php

declare(strict_types=1);

namespace App\Domain\Push;

use App\Models\PushToken;
use App\Models\User;
use App\Support\DailyLimit;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\PersonalAccessToken;

final class PushTokens
{
    private const int MAXIMUM = 10;

    /** A token names a phone, not a person: it follows whoever is signed in on it now. */
    public static function register(User $user, mixed $token, mixed $platform): void
    {
        if (! is_string($token) || preg_match('/^Expo(nent)?PushToken\[[^\s\[\]\x00-\x1F\x7F-\xFF]{1,200}\]$/D', $token) !== 1
            || ! in_array($platform, ['ios', 'android'], true)) {
            throw new ServiceError('invalid');
        }
        DB::transaction(function () use ($user, $token, $platform): void {
            // Two phones signing up at once take turns, so the limit holds.
            DailyLimit::takeTurns($user->id);
            PushToken::query()->upsert([['user_id' => $user->id, 'token' => $token, 'platform' => $platform]], ['token'], ['user_id', 'platform', 'updated_at']);
            $keep = PushToken::query()->where('user_id', $user->id)->orderByRaw('(token = ?) DESC', [$token])
                ->orderByDesc('updated_at')->orderByDesc('id')->limit(self::MAXIMUM)->pluck('id');
            PushToken::query()->where('user_id', $user->id)->whereNotIn('id', $keep)->delete();
        }, 3);
    }

    /**
     * Whoever signs out takes the phone's token along. A sign-in that ran out does not, and that phone would go on ringing.
     * Runs from routes/console.php.
     */
    public static function forgetSignedOut(): void
    {
        PushToken::query()->whereNotIn('user_id', PersonalAccessToken::query()->where('tokenable_type', (new User)->getMorphClass())
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', Iso::instant(now())))->select('tokenable_id'))->delete();
    }
}
