<?php

declare(strict_types=1);

/** Rules and limits. The same numbers as `src/config` in the app: change both. */
return [
    'minimum_age' => 18,

    // Addresses of the proxies in front of this server, see App\Http\Middleware\TrustedProxies. Empty: nobody is believed.
    'trusted_proxies' => array_values(array_filter(array_map(trim(...), explode(',', (string) env('TRUSTED_PROXIES', ''))))),

    'groups' => [
        'maximum_members' => 6, 'open_from' => 3, 'maximum_open_requests_per_concert' => 3,
        // New groups by one person in 24 hours.
        'maximum_new_per_day' => 5,
        // A note reaches a stranger who has not agreed to anything. So asking is limited, and cancelling gives nothing back:
        // for one person in 24 hours, for one person and group in total, and after the organizer said no.
        'maximum_requests_per_day' => 10, 'maximum_requests_per_group' => 3,
        'days_to_wait_after_decline' => 7, 'final_decline' => 2,
        // Asking the same group again sooner than this does not make the organizer's phone ring again.
        'quiet_minutes' => 60,
        // The organizer sees those who have waited longest. The next ones move up when these are answered.
        'requests_shown' => 50,
        // See Membership::shortened(). The migration that shortened old rows used the same number.
        'history_entries' => 20,
    ],

    // Concerts that are over or cancelled do not count.
    'plans' => ['maximum_coming' => 30],

    // Age limits in a plan come in steps, so that changing them never tells someone's age more closely than one step. A range
    // starts at a step and ends just before one, or at the oldest age, and covers at least this many ages: 18-29, 25-34, 90-99.
    'age_limits' => [
        'steps' => [18, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95],
        'oldest' => 99,
        'minimum_ages' => 10,
    ],

    // How often one person may change an answer that decides which groups they see, in 24 hours and in 30 days, over all
    // concerts. Enough for changing one's mind. It makes working out the age or budget of others slow, see docs/PRIVACY-CHECK.md.
    'answer_changes' => [
        'age_limits' => ['day' => 3, 'month' => 4],
        'budget' => ['day' => 3, 'month' => 6],
        'room' => ['day' => 5, 'month' => 15],
        'gender' => ['day' => 2, 'month' => 3],
        'birth_date' => ['day' => 1, 'month' => 2],
        'section' => ['day' => 3, 'month' => 6],
        'origin' => ['day' => 3, 'month' => 6],
    ],

    'chat' => [
        'reactions' => ['❤️', '👍', '😂', '🎉', '😮', '😢'],
        'maximum_pins' => 20,
        'maximum_video_bytes' => 50 * 1024 * 1024,
        'maximum_photo_bytes' => 10 * 1024 * 1024,
        // With less than this left on the disk, no more photos and videos: the database needs room to go on working.
        'minimum_free_bytes' => 1024 * 1024 * 1024,
    ],

    // Off by the owner's choice: nobody can delete their own account in the app. Someone who says they are under 18 is still
    // removed. Both app stores ask for deletion in the app, so look at this again before a release (docs/GOING-LIVE.md).
    'account_deletion' => (bool) env('ACCOUNT_DELETION', false),

    'fan_concerts' => [
        'maximum_per_day' => 3,
        // Different people. From here on nobody can join until a moderator has checked the concert.
        'reports_until_review' => 3,
        'assumed_hours' => 3,
        'furthest_days' => 730,
        'same_show_within_km' => 50,
    ],

    'matching' => [
        'weights' => ['travel' => 25, 'budget' => 20, 'section' => 15, 'music' => 15, 'style' => 15, 'language' => 10],
        'partial' => 0.5,
        // More takes seconds. A concert with more groups that fit has plenty of good ones among these.
        'compared_groups' => 500,
        // Times a power of ten.
        'budget_steps' => [10, 15, 22, 33, 47, 68],
        'budget_full_within' => 0.15,
        'budget_zero_at' => 0.6,
        // The ticket section counts once this many members share it, in a group with at least so many. See Matcher.
        'section_shared_by' => 2,
        'section_group_from' => 3,
        'music_full_at' => 3,
        'close_match_minimum' => 40,
        'reason_minimum_share' => 0.75,
        'maximum_reasons' => 3,
    ],

    'sign_in' => [
        // Per network, code requests and sign-ins together. Many people can share one: a venue's Wi-Fi, a mobile network.
        'requests_per_minute' => 30,
        'code_minutes' => 10, 'code_attempts' => 5, 'token_days' => 90, 'deletion_minutes' => 15,
        // For one address: from one network, and from everywhere together. Up to the last number, a network that has not
        // asked for this address in the last hour still gets one, so that strangers do not lock its owner out.
        'codes_per_hour' => 5, 'codes_per_hour_everywhere' => 15, 'codes_per_hour_at_most' => 40,
        // Sign-in emails for a block of networks (IPv4 /24, IPv6 /48), and of the whole server.
        'emails_per_minute_per_block' => 10, 'emails_per_minute' => (int) env('SIGN_IN_EMAILS_PER_MINUTE', 60),
        // From here on every new code for that address allows one try instead of five.
        'wrong_codes_per_day' => 50,
        // Before the password is looked at, because hashing is slow on purpose. For one account from one network, for a network and
        // for a block of them, in a minute. Then for one account from everywhere, where a block that has not tried it yet still
        // gets one up to the last number. Whoever can read the email always gets in with a new password.
        'wrong_passwords' => [
            'per_minute' => 5, 'per_minute_per_network' => 20, 'per_minute_per_block' => 60,
            'per_ten_minutes_everywhere' => 20, 'per_ten_minutes_at_most' => 60,
        ],
        // How long a profile is refused after a birth date under 18. A day, because it can be a birthday in another time zone.
        'underage_wait_hours' => 24,
        // After the last sign-in. Suspended people are kept.
        'keep_without_profile_days' => 30,
        'google_client_ids' => array_values(array_filter(explode(',', (string) env('GOOGLE_CLIENT_IDS', '')))),
        'apple_client_ids' => array_values(array_filter(explode(',', (string) env('APPLE_CLIENT_IDS', '')))),
    ],

    // After an account is deleted, reports keep what that person wrote for this long, so that a moderator can still decide.
    // Then it is erased. The privacy notice must say the same number.
    'safety' => [
        'keep_deleted_text_days' => 60,
        // How long someone with open reports, or whom others blocked, is still recognized after deleting the account.
        'keep_deleted_identity_days' => 60,
        // For App\Domain\Accounts\SuspensionFingerprints. Not APP_KEY, because that one may be changed and this one never.
        'suspension_key' => env('SUSPENSION_KEY'),
    ],

    // The website for moderators, see docs/ADMIN-API.md. With the key it may say from which network a visitor comes.
    'admin' => [
        'site_url' => rtrim((string) env('ADMIN_SITE_URL'), '/'),
        'site_key' => env('ADMIN_SITE_KEY'),
        'token_hours' => 12, 'idle_hours' => 2, 'invitation_days' => 7,
        'statistics_seconds' => 60, 'health_seconds' => 10,
    ],

    // Off until the owner decides: it sends requests to Expo.
    'push' => ['enabled' => (bool) env('EXPO_PUSH_ENABLED', false), 'access_token' => env('EXPO_ACCESS_TOKEN')],

    // From where on fanvoy:production-check says something. They depend on the computer the server runs on.
    'production_check' => [
        'disk_warning_megabytes' => (int) env('CHECK_DISK_WARNING_MB', 10240),
        'password_milliseconds' => ['least' => (int) env('CHECK_PASSWORD_MS_LEAST', 100), 'most' => (int) env('CHECK_PASSWORD_MS_MOST', 600)],
        'queue_wait_minutes' => (int) env('CHECK_QUEUE_WAIT_MINUTES', 5),
        'php_memory_megabytes' => (int) env('CHECK_PHP_MEMORY_MB', 256),
    ],

    // The age and identity check. Empty until the owner has chosen a provider.
    'identity' => ['provider' => env('IDENTITY_PROVIDER')],
];
