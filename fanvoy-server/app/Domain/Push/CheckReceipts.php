<?php

declare(strict_types=1);

namespace App\Domain\Push;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/** Asks Expo later whether Apple and Google took the notifications. */
final class CheckReceipts implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $timeout = 40;

    /** @var array<int> seconds */
    public array $backoff = [300, 1800];

    /** @param  array<string, array{id: string, at: string}>  $sent  ticket to push token row */
    public function __construct(public readonly array $sent) {}

    public function handle(): void
    {
        if (! config('fanvoy.push.enabled')) {
            return;
        }
        $receipts = Expo::post('getReceipts', ['ids' => array_map(strval(...), array_keys($this->sent))]);
        foreach ($this->sent as $ticket => $phone) {
            Expo::settle($receipts[$ticket] ?? null, $phone);
        }
    }
}
