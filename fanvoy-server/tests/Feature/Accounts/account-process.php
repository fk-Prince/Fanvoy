<?php

declare(strict_types=1);

/** Run by PasswordRaceTest in its own process: `<what> <email> <password> [<challenge> <code>]` or `change <token> <old> <new>`. Prints what came of it. */

use App\Domain\Accounts\Accounts;
use App\Support\ServiceError;
use Illuminate\Contracts\Console\Kernel;
use Laravel\Sanctum\PersonalAccessToken;

require __DIR__.'/../../../vendor/autoload.php';
$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (! str_starts_with((string) config('database.connections.pgsql.database'), 'fanvoy_test')) {
    exit('wrong_database');
}

$accounts = $app->make(Accounts::class);
[, $what, $who, $password] = $argv;
try {
    if ($what === 'change') {
        $token = PersonalAccessToken::findToken($who);
        $accounts->changePassword($token->tokenable->withAccessToken($token), $password, $argv[4], null);
    } else {
        $user = match ($what) {
            'sign-in' => $accounts->byPassword($who, $password, 'network', 'block'),
            'sign-up' => $accounts->signUp($who, $password, $argv[4], $argv[5]),
            'reset' => $accounts->resetPassword($who, $password, $argv[4], $argv[5]),
        };
        $accounts->issueToken($user, 'password', 'Process');
    }
    echo 'done';
} catch (ServiceError $error) {
    echo $error->errorCode;
}
