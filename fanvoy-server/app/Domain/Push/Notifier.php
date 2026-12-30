<?php

declare(strict_types=1);

namespace App\Domain\Push;

use App\Models\Concert;
use App\Models\Group;
use App\Models\Message;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Tells phones that something happened. Safe to call inside a transaction: the job is queued after the commit, and a
 * queue that is down never fails the request. Only ids are queued. Who may be told is decided when the job runs.
 */
final class Notifier
{
    /** To the organizer: someone asked to join. */
    public static function requestReceived(Group $group, string $requesterId): void
    {
        self::queue(new SendPush(Kind::RequestReceived, $group->id, $requesterId));
    }

    /** To the person who asked. */
    public static function requestAnswered(Group $group, string $requesterId, bool $accepted): void
    {
        self::queue(new SendPush($accepted ? Kind::RequestAccepted : Kind::RequestDeclined, $group->id, $requesterId));
    }

    /** To the other members of the group. */
    public static function messageSent(Message $message): void
    {
        self::queue(new SendPush(Kind::Message, $message->id));
    }

    /** To everyone with a plan for this concert. */
    public static function concertChanged(Concert $concert): void
    {
        self::queue(new SendPush(Kind::ConcertChanged, $concert->id));
    }

    private static function queue(SendPush $job): void
    {
        if (! config('fanvoy.push.enabled')) {
            return;
        }
        DB::afterCommit(static function () use ($job): void {
            try {
                Bus::dispatch($job);
            } catch (Throwable $error) {
                report($error);
            }
        });
    }
}
