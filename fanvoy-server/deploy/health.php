<?php

// Asks the server itself how it is, and prints one line for each problem. Run by health-check.sh, as the user "fanvoy".
// Never prints anything about a person.

declare(strict_types=1);

use App\Domain\Admin\Health;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

const OLDEST_JOB_MINUTES = 5;

require __DIR__.'/../vendor/autoload.php';
(require __DIR__.'/../bootstrap/app.php')->make(Kernel::class)->bootstrap();

$health = Health::get();
$problems = [];
if (! $health['database']) {
    $problems[] = 'database: does not answer';
}
if (! $health['live']) {
    $problems[] = 'live updates: Reverb does not answer';
}
if ($health['database'] && ! $health['scheduler']['ok']) {
    $problems[] = 'scheduler: has not run for more than 3 minutes';
}
$waiting = rescue(fn (): bool => DB::table(config('queue.connections.database.table'))->whereNull('reserved_at')
    ->where('available_at', '<', now()->subMinutes(OLDEST_JOB_MINUTES)->getTimestamp())->exists(), false, false);
if ($waiting) {
    $problems[] = 'worker: work has been waiting for more than '.OLDEST_JOB_MINUTES.' minutes';
}
if (($health['queue']['failed'] ?? 0) > 0) {
    // Without the number: a changed line is a new alert.
    $problems[] = 'worker: some work failed. Look at: sudo bash artisan.sh queue:failed';
}
if (! $health['storage']['ok']) {
    $problems[] = 'photos and videos: less than 1 GB free, or Supabase does not work. Look at: sudo bash artisan.sh fanvoy:storage-check';
}
echo 'ASKED', PHP_EOL, implode(PHP_EOL, $problems), $problems === [] ? '' : PHP_EOL;
