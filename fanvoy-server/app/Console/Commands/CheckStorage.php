<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Support\MediaFiles;
use Illuminate\Console\Command;

/** Says in plain words where photos and videos are kept and whether that works. Never shows a key. */
final class CheckStorage extends Command
{
    protected $signature = 'fanvoy:storage-check {--brief : One line and one short request, for start.cmd}';

    protected $description = 'Check whether photos and videos can be kept in Supabase';

    public function handle(): int
    {
        if ($this->option('brief')) {
            $this->line(__('storage.brief.'.(MediaFiles::isOn() ? (MediaFiles::answers() ? 'supabase' : 'silent') : (MediaFiles::isSomeAway() ? 'left' : 'local'))));

            return self::SUCCESS;
        }
        if (! MediaFiles::isOn()) {
            return $this->sayOff();
        }
        $failure = MediaFiles::check();
        if ($failure !== null) {
            return $this->sayFailure($failure['step'], $failure['why']);
        }
        $this->info(__('storage.works'));
        $this->line(__('storage.waiting', ['count' => MediaFiles::countWaiting()]));
        MediaFiles::staysHere() && $this->warn(__('storage.stays'));
        // The check only sends a tiny file, so it does not notice that larger ones are refused.
        $why = MediaFiles::tryAgainNow();
        if ($why !== null && $why !== 'unreachable') {
            $this->warn(__('storage.last_time', ['why' => $why]));
            $this->sayWhatToDo($why);
        }

        return self::SUCCESS;
    }

    private function sayOff(): int
    {
        $missing = MediaFiles::missing();
        // The bucket has a name of its own accord, so it is no sign that someone has begun.
        if (count($missing) === 4) {
            if (MediaFiles::isSomeAway()) {
                $this->error(__('storage.left'));

                return self::FAILURE;
            }
            $this->line(__('storage.off'));

            return self::SUCCESS;
        }
        $this->error(__('storage.incomplete', ['names' => implode(', ', $missing)]));

        return self::FAILURE;
    }

    private function sayFailure(string $step, string $why): int
    {
        if ($why === 'public') {
            $this->error(__('storage.public'));

            return self::FAILURE;
        }
        $this->error(__('storage.failed', ['step' => __("storage.steps.{$step}"), 'why' => $why]));
        $this->sayWhatToDo($why);

        return self::FAILURE;
    }

    private function sayWhatToDo(string $why): void
    {
        $this->line(__('storage.do.'.match (true) {
            // 540 is a project that is paused.
            in_array($why, ['unreachable', 'HTTP 540'], true) => 'unreachable',
            $why === 'owner' => 'owner',
            in_array($why, ['InvalidAccessKeyId', 'SignatureDoesNotMatch', 'AccessDenied', 'Unauthorized', 'HTTP 401', 'HTTP 403'], true) => 'key',
            in_array($why, ['NoSuchBucket', 'HTTP 404'], true) => 'bucket',
            in_array($why, ['type', 'InvalidMimeType'], true) => 'type',
            in_array($why, ['EntityTooLarge', 'HTTP 402', 'HTTP 413', 'HTTP 507'], true) => 'large',
            default => 'other',
        }, ['bucket' => (string) config('filesystems.disks.supabase.bucket')]));
    }
}
