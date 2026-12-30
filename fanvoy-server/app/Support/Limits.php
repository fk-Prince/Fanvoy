<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;

/** How often one person may call the API. A guest counts by network. */
final class Limits
{
    /** Name of the limiter, then for each limit the start of its key, how many, and in how many seconds. */
    private const array PER_PERSON = [
        'api' => [['', 240, 60]],
        'writes' => [['w:', 40, 60]],
        'messages' => [['m:', 60, 60]],
        'reports' => [['r:', 20, 3600]],
        // Compares hundreds of groups each time.
        'suggestions' => [['g:', 15, 60]],
        // Decoding a photo takes far more of the server than anything else a person can ask for.
        'photos' => [['p:', 5, 60], ['pd:', 30, 86_400]],
        // Photos and videos in chats. Several are chosen at once, and each is a message.
        'media' => [['v:', 20, 60], ['vd:', 150, 86_400]],
    ];

    private const array TELLS_THE_WAIT = ['photos', 'media'];

    public static function register(): void
    {
        foreach (self::PER_PERSON as $name => $limits) {
            RateLimiter::for($name, function (Request $request) use ($name, $limits): array {
                // Per person, so that people behind one shared address do not use up each other's share.
                $who = (string) (Auth::guard('sanctum')->id() ?? Network::of($request));

                return array_map(function (array $limit) use ($name, $who): Limit {
                    $made = new Limit($limit[0].$who, $limit[1], $limit[2]);

                    return in_array($name, self::TELLS_THE_WAIT, true) ? $made->response(self::wait(...)) : $made;
                }, $limits);
            });
        }
        // A chat full of photos, and a video in many parts. The address carries no token, so it is the signature that tells who
        // asks. Without a valid one it counts by network, so that made-up addresses never use up someone's share.
        RateLimiter::for('media-files', fn (Request $r): Limit => $r->hasValidSignature()
            ? new Limit('v:'.$r->route('viewer'), 1200, 60)
            : new Limit('n:'.Network::of($r), 240, 60));
        // The website for moderators. Its own middleware has already said who asks.
        RateLimiter::for('admin', fn (Request $r): Limit => Limit::perMinute(300)->by('a:'.$r->user()->id)->response(self::wait(...)));
        RateLimiter::for('admin-guest', fn (Request $r): Limit => Limit::perMinute(30)->by('ag:'.Network::of($r))->response(self::wait(...)));
        RateLimiter::for('sign-in', fn (Request $r) => Limit::perMinute(config('fanvoy.sign_in.requests_per_minute'))->by('s:'.Network::of($r))->response(self::wait(...)));
    }

    /** Forgets how much a person did. For a deleted account. */
    public static function forget(string $userId): void
    {
        foreach (self::PER_PERSON as $name => $limits) {
            foreach ($limits as [$start]) {
                // As the framework's ThrottleRequests makes them.
                RateLimiter::clear(md5($name.$start.$userId));
            }
        }
    }

    /** Those of an hour or longer that this person has used, for an account that is about to be deleted. @return list<array{string, int, Carbon}> key without the person, times, end */
    public static function running(string $userId): array
    {
        $running = [];
        foreach (self::PER_PERSON as $name => $limits) {
            foreach ($limits as [$start, , $seconds]) {
                $key = md5($name.$start.$userId);
                $times = (int) RateLimiter::attempts($key);
                if ($seconds >= 3600 && $times > 0) {
                    $running[] = [$name.$start, $times, now()->addSeconds(RateLimiter::availableIn($key))];
                }
            }
        }

        return $running;
    }

    /** Goes on counting where an earlier account of the same person stopped. */
    public static function bring(string $userId, string $key, int $times, Carbon $endsAt): void
    {
        $key = md5($key.$userId);
        $missing = $times - (int) RateLimiter::attempts($key);
        if ($missing > 0) {
            RateLimiter::increment($key, max(1, (int) ceil(now()->diffInSeconds($endsAt))), $missing);
        }
    }

    /** @param array<string, int|string> $headers */
    private static function wait(Request $request, array $headers): never
    {
        throw new ServiceError('too_many_attempts', ['retryAfter' => (int) $headers['Retry-After']]);
    }
}
