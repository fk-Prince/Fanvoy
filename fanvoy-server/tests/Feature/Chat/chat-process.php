<?php

declare(strict_types=1);

/** Run by RaceTest in its own process: `send|pin|react <user> <group> <message>` or `remove <user> <group>`. Prints what came of it. */

use App\Domain\Chat\Chat;
use App\Domain\Chat\Pins;
use App\Domain\Chat\Reactions;
use App\Domain\Groups\GroupRules;
use App\Models\Group;
use App\Support\ConcertLock;
use App\Support\ServiceError;
use Illuminate\Contracts\Console\Kernel;

require __DIR__.'/../../../vendor/autoload.php';
$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (! str_starts_with((string) config('database.connections.pgsql.database'), 'fanvoy_test')) {
    exit('wrong_database');
}
// Never the real photos, also when an action uses files one day.
config(['filesystems.disks.local.root' => storage_path('framework/testing/disks/process')]);

[, $action, $userId, $groupId] = $argv;
try {
    if ($action === 'send') {
        Chat::send($userId, $groupId, $argv[4], 'From the process');
    } elseif ($action === 'pin') {
        Pins::set($userId, $groupId, $argv[4], true);
    } elseif ($action === 'react') {
        Reactions::set($userId, $groupId, $argv[4], '😂');
    } else {
        $group = Group::query()->findOrFail($groupId);
        ConcertLock::run($group->concert_id, fn () => GroupRules::endMembership($group, $userId, 'removed', now()));
    }
    echo 'done';
} catch (ServiceError $error) {
    echo $error->errorCode;
}
