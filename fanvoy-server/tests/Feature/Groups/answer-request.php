<?php

declare(strict_types=1);

/**
 * One organizer accepting one request in a process of its own, for SameMomentTest.
 * Arguments: organizer, group, membership. Prints `accepted` or the error code.
 */

use App\Domain\Groups\Groups;
use App\Models\User;
use App\Support\ServiceError;
use Illuminate\Contracts\Console\Kernel;

require __DIR__.'/../../../vendor/autoload.php';
$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

if (! str_starts_with((string) config('database.connections.pgsql.database'), 'fanvoy_test')) {
    exit('wrong database');
}
[, $organizer, $group, $membership] = $argv;
try {
    Groups::respond(User::query()->findOrFail($organizer), $group, $membership, true);
    echo 'accepted';
} catch (ServiceError $error) {
    echo $error->errorCode;
}
