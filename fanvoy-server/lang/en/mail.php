<?php

declare(strict_types=1);

return [
    'sign_in_code' => [
        'subject' => 'Your Fanvoy code',
        'intro' => 'Your Fanvoy code, to sign up or to choose a new password, is:',
        'expires' => 'It works for :minutes minutes, only once, and only on the phone that asked for it. Never share it with anyone.',
        'ignore' => 'If you did not ask for this code, ignore this email. Without the code, nobody can sign up with your address or change your password.',
    ],
    'new_sign_in' => [
        'subject' => 'New sign-in to Fanvoy',
        'intro' => 'Someone signed in to your Fanvoy account.',
        'device' => 'Phone: :device',
        'time' => 'Time: :at',
        'mine' => 'If this was you, you do not need to do anything.',
        'not_mine' => 'If it was not you: open Fanvoy, choose "Forgot password" and set a new one. That signs out every other phone. Then check who else can open your email or your Google or Apple account.',
    ],
    'password_changed' => [
        'subject' => 'Your Fanvoy password was changed',
        'intro' => 'The password of your Fanvoy account was set or changed.',
        'time' => 'Time: :at',
        'mine' => 'If this was you, you do not need to do anything.',
        'not_mine' => 'If it was not you: open Fanvoy, choose "Forgot password" and set a new one. That signs out every other phone. Then check who else can open your email.',
    ],
];
