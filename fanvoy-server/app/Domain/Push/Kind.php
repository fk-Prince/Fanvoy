<?php

declare(strict_types=1);

namespace App\Domain\Push;

/** The value is also the key of the sentence in `lang/en/push.php`. */
enum Kind: string
{
    case RequestReceived = 'request_received';
    case RequestAccepted = 'request_accepted';
    case RequestDeclined = 'request_declined';
    case Message = 'message';
    case ConcertChanged = 'concert_changed';

    /** The switch under `notifications` in a person's settings. */
    public function setting(): string
    {
        return match ($this) {
            self::RequestReceived, self::RequestAccepted, self::RequestDeclined => 'requests',
            self::Message => 'messages',
            self::ConcertChanged => 'concertChanges',
        };
    }
}
