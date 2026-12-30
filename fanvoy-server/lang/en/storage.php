<?php

/** What `fanvoy:storage-check` and `fanvoy:storage-back` say. For an owner who is not a programmer. */
return [
    'off' => 'Supabase is off. Photos and videos are kept on this computer.',
    'incomplete' => 'Supabase is off, because these lines in .env are still empty: :names. Fill them in, or empty all of them. Then use stop.cmd and start.cmd.',
    'works' => 'Supabase works. Photos and videos are moved there about a minute after they arrive.',
    'stays' => 'Files stay on this computer for now, because "fanvoy:storage-back" was used. To move them to Supabase again, run: php artisan fanvoy:storage-back --undo',
    'left' => 'Supabase is off, but some photos and videos are only there and cannot be seen now. Nothing is lost. Fill in the SUPABASE lines in .env again, use stop.cmd and start.cmd, and run: php artisan fanvoy:storage-back. If those files are gone for good, delete the file storage\\app\\private\\in-supabase, and this message ends.',
    'last_time' => 'But the last time, some files could not be moved (:why). They are tried again now.',
    'waiting' => 'Files waiting on this computer: :count.',

    'brief' => [
        'local' => 'Photos and videos are kept: on this computer.',
        'supabase' => 'Photos and videos are kept: in Supabase, which answers.',
        'left' => 'Photos and videos are kept: on this computer. OLDER ONES ARE STILL IN SUPABASE, which is off, so nobody can see them. To bring them back, fill in the SUPABASE lines in .env again and run: php artisan fanvoy:storage-back',
        'silent' => 'Photos and videos are kept: in Supabase, which does NOT answer. New ones stay on this computer until it does. For the reason, run: php artisan fanvoy:storage-check',
    ],

    'public' => 'DANGER: the bucket is PUBLIC. Anyone who gets hold of an address could open people\'s photos. Fanvoy moves nothing there until this is fixed. In Supabase, open Storage, choose the bucket, then "Edit bucket", and switch "Public bucket" off. Then run this check again.',
    'failed' => 'Supabase does not work yet. It stopped at: :step (:why).',
    'steps' => [
        'upload' => 'sending a file', 'size' => 'asking for its size', 'list' => 'listing files', 'read' => 'opening it with a temporary address',
        'private' => 'checking that the bucket is private', 'copy' => 'copying it', 'delete' => 'deleting it',
        'owner' => 'looking whose bucket it is',
    ],
    'do' => [
        'unreachable' => 'Check the internet connection and SUPABASE_S3_ENDPOINT in .env, and look on supabase.com whether the project is paused: then press "Restore project".',
        'key' => 'Make a new access key in Supabase under Storage, S3, and put both parts in .env as SUPABASE_S3_KEY and SUPABASE_S3_SECRET.',
        'bucket' => 'Make a private bucket with the name from SUPABASE_BUCKET in .env (:bucket) in Supabase under Storage.',
        'type' => 'Open the bucket\'s settings in Supabase and remove limits on the kind of files.',
        'large' => 'Set the limit for the size of files in Supabase to at least 50 MB, and look whether the plan is full.',
        'owner' => 'Another Fanvoy database uses this bucket (:bucket). On a test server, use a bucket of its own: otherwise each would delete the photos of the other. If this is your only server and you moved or restored its database, open the bucket in Supabase, delete the file owner.txt, and run this check again.',
        'other' => 'Compare the five SUPABASE lines in .env with the page Storage, S3 in Supabase, and make sure the S3 connection is switched on there.',
    ],

    'back' => [
        'off' => 'Supabase is off, so there is nothing to bring back. If files are still there, fill in the SUPABASE lines in .env first.',
        'start' => 'Bringing all photos and videos back to this computer. This can take a while.',
        'done' => 'Brought back: :count. New files stay on this computer from now on.',
        'next' => 'Now empty the five SUPABASE lines in .env, use stop.cmd and start.cmd, and look at a few photos in the app. Only then delete the bucket in Supabase: nothing was deleted there.',
        'failed' => 'Not brought back: :count. Do not change .env yet. Run this command again. If it goes on, run: php artisan fanvoy:storage-check',
        'no_room' => 'There is not enough room on this computer for the rest. Make room, then run this command again. Do not change .env yet. If you would rather leave everything in Supabase, run: php artisan fanvoy:storage-back --undo',
        'broken' => 'Supabase stopped answering. Do not change .env yet. Run: php artisan fanvoy:storage-check',
        'undone' => 'Files are moved to Supabase again.',
    ],
];
