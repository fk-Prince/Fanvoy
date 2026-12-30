<?php

declare(strict_types=1);

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Foundation\Events\Dispatchable;

/** Sent through App\Support\Changes only, which keeps a live server that is down away from the request. */
final class Changed implements ShouldBroadcast
{
    use Dispatchable;

    /**
     * @param  array<string>  $userIds  at most 100, the limit of the protocol
     * @param  array<string>  $topics
     */
    public function __construct(
        public readonly array $userIds,
        public readonly array $topics,
        private readonly bool $rightAway = true,
    ) {}

    public function shouldBroadcastNow(): bool
    {
        return $this->rightAway;
    }

    /** @return array<PrivateChannel> */
    public function broadcastOn(): array
    {
        return array_map(fn (string $id): PrivateChannel => new PrivateChannel("user.{$id}"), $this->userIds);
    }

    public function broadcastAs(): string
    {
        return 'changed';
    }

    /** @return array{topics: array<string>} */
    public function broadcastWith(): array
    {
        return ['topics' => $this->topics];
    }
}
