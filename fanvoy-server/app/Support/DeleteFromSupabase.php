<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Throwable;

/** See {@see MediaFiles::delete()}. When Supabase does not answer for hours, the cleanup deletes these files a day later. */
final class DeleteFromSupabase implements ShouldQueue
{
    use Queueable;

    private const array WAIT_SECONDS = [60, 600, 3600];

    public int $tries = 4;

    public int $timeout = 60;

    /** @param  array<string>  $paths */
    public function __construct(public readonly array $paths) {}

    public function handle(): void
    {
        try {
            MediaFiles::deleteInSupabase($this->paths);
        } catch (Throwable) {
            if ($this->attempts() < $this->tries) {
                $this->release(self::WAIT_SECONDS[$this->attempts() - 1]);
            }
        }
    }
}
