<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Support\MediaFiles;
use Illuminate\Console\Command;
use Throwable;

/** For an owner who stops using Supabase: without its keys, files that are only there cannot be reached. */
final class BringStorageBack extends Command
{
    protected $signature = 'fanvoy:storage-back {--undo : Move files to Supabase again}';

    protected $description = 'Bring all photos and videos from Supabase back to this computer';

    public function handle(): int
    {
        if (! MediaFiles::isOn()) {
            $this->line(__('storage.back.off'));

            return self::FAILURE;
        }
        if ($this->option('undo')) {
            MediaFiles::stayHere(false);
            $this->info(__('storage.back.undone'));

            return self::SUCCESS;
        }
        $this->line(__('storage.back.start'));
        try {
            $done = MediaFiles::bringBack();
        } catch (Throwable) {
            $this->error(__('storage.back.broken'));

            return self::FAILURE;
        }
        $this->info(__('storage.back.done', ['count' => $done['brought']]));
        if ($done['noRoom'] || $done['failed'] > 0) {
            $this->error($done['noRoom'] ? __('storage.back.no_room') : __('storage.back.failed', ['count' => $done['failed']]));

            return self::FAILURE;
        }
        $this->line(__('storage.back.next'));

        return self::SUCCESS;
    }
}
