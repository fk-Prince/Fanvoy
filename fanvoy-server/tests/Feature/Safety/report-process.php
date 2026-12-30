<?php

declare(strict_types=1);

/** Run by ReportRaceTest in its own process: `report <user> <message>`, `delete <message>` or `block <user> <other>`. Prints what came of it. */

use App\Domain\Safety\Blocking;
use App\Domain\Safety\Reporting;
use App\Domain\Safety\ReportTarget;
use App\Models\Message;
use App\Models\User;
use Illuminate\Contracts\Console\Kernel;

require __DIR__.'/../../../vendor/autoload.php';
$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (! str_starts_with((string) config('database.connections.pgsql.database'), 'fanvoy_test')) {
    exit('wrong_database');
}
// Never the real photos, also when an action uses files one day.
config(['filesystems.disks.local.root' => storage_path('framework/testing/disks/process')]);

if ($argv[1] === 'report') {
    Reporting::store(User::query()->findOrFail($argv[2]), new ReportTarget('message', $argv[3]), 'harassment', '');
} elseif ($argv[1] === 'block') {
    Blocking::block($argv[2], $argv[3]);
} else {
    Message::query()->whereKey($argv[2])->delete();
}
echo 'done';
