<?php

declare(strict_types=1);

/** Run by InvitationRaceTest in its own process: `accept <code> <name>` or `deactivate <by> <admin>`. Prints what came of it. */

use App\Domain\Admin\AdminAccounts;
use App\Domain\Admin\Invitations;
use App\Models\Admin;
use App\Support\ServiceError;
use Illuminate\Contracts\Console\Kernel;

require __DIR__.'/../../../vendor/autoload.php';
$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (! str_starts_with((string) config('database.connections.pgsql.database'), 'fanvoy_test')) {
    exit('wrong_database');
}

try {
    $argv[1] === 'accept' ? Invitations::accept($argv[2], $argv[3], 'a long test password')
        : AdminAccounts::deactivate(Admin::query()->findOrFail($argv[2]), $argv[3], 'At the same moment');
    echo 'done';
} catch (ServiceError $error) {
    echo $error->errorCode;
}
