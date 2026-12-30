<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Default Filesystem Disk
    |--------------------------------------------------------------------------
    |
    | Here you may specify the default filesystem disk that should be used
    | by the framework. The "local" disk, as well as a variety of cloud
    | based disks are available to your application for file storage.
    |
    */

    'default' => env('FILESYSTEM_DISK', 'local'),

    /*
    |--------------------------------------------------------------------------
    | Filesystem Disks
    |--------------------------------------------------------------------------
    |
    | Below you may configure as many filesystem disks as necessary, and you
    | may even configure multiple disks for the same driver. Examples for
    | most supported storage drivers are configured here for reference.
    |
    | Supported drivers: "local", "ftp", "sftp", "s3"
    |
    */

    'disks' => [

        'local' => [
            'driver' => 'local',
            'root' => storage_path('app/private'),
            'serve' => false,
            'throw' => false,
            'report' => false,
        ],

        'public' => [
            'driver' => 'local',
            'root' => storage_path('app/public'),
            'url' => rtrim(env('APP_URL', 'http://localhost'), '/').'/storage',
            'visibility' => 'public',
            'throw' => false,
            'report' => false,
        ],

        's3' => [
            'driver' => 's3',
            'key' => env('AWS_ACCESS_KEY_ID'),
            'secret' => env('AWS_SECRET_ACCESS_KEY'),
            'region' => env('AWS_DEFAULT_REGION'),
            'bucket' => env('AWS_BUCKET'),
            'url' => env('AWS_URL'),
            'endpoint' => env('AWS_ENDPOINT'),
            'use_path_style_endpoint' => env('AWS_USE_PATH_STYLE_ENDPOINT', false),
            'throw' => false,
            'report' => false,
        ],

        // Photos and videos in the owner's Supabase project. Off without the first four values. Only App\Support\MediaFiles uses it.
        'supabase' => [
            'driver' => 's3',
            'endpoint' => rtrim(trim((string) env('SUPABASE_S3_ENDPOINT')), '/'),
            'region' => trim((string) env('SUPABASE_S3_REGION')),
            'key' => trim((string) env('SUPABASE_S3_KEY')),
            'secret' => trim((string) env('SUPABASE_S3_SECRET')),
            'bucket' => trim((string) env('SUPABASE_BUCKET')) ?: 'fanvoy',
            'use_path_style_endpoint' => true,
            // Supabase has no permissions for single files. Without this, every copy would first ask for them.
            'visibility' => 'private',
            'retain_visibility' => false,
            // Newer versions of the library add checksums that Supabase does not know.
            'request_checksum_calculation' => 'when_required',
            'response_checksum_validation' => 'when_required',
            // A Supabase that does not answer must not hold anything up. Uploads get more time, see MediaFiles. Whatever fails is
            // tried again later anyway.
            'http' => ['connect_timeout' => 3, 'timeout' => 10],
            'retries' => 0,
            // Large files are not kept in memory when they come back.
            'stream_reads' => true,
            // Not the settings of other programs of whoever runs this server.
            'use_aws_shared_config_files' => false,
            'throw' => true,
            'report' => false,
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | Symbolic Links
    |--------------------------------------------------------------------------
    |
    | Here you may configure the symbolic links that will be created when the
    | `storage:link` Artisan command is executed. The array keys should be
    | the locations of the links and the values should be their targets.
    |
    */

    'links' => [
        public_path('storage') => storage_path('app/public'),
    ],

];
