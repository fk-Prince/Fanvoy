<?php

declare(strict_types=1);

use App\Models\Admin;
use App\Models\User;

/** App users come in with a token (guard `sanctum`). Moderators sign in to the web pages (guard `admin`). They never mix. */
return [
    'defaults' => ['guard' => 'admin', 'passwords' => null],

    'guards' => [
        'admin' => ['driver' => 'session', 'provider' => 'admins'],
    ],

    'providers' => [
        'users' => ['driver' => 'eloquent', 'model' => User::class],
        'admins' => ['driver' => 'eloquent', 'model' => Admin::class],
    ],

    'passwords' => [],

    'password_timeout' => 3600,
];
