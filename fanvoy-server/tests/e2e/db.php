<?php

declare(strict_types=1);

/**
 * What the end-to-end check needs directly from its own database. Started by two-people.mjs only.
 *
 *   php db.php prepare <marker>   empties the test database, seeds the invented concerts and leaves a mark
 *   php db.php stored <email>     which columns of this person are filled, without the values
 *   php db.php traces <text>...   how many rows of each table contain one of these texts
 *   php db.php jobs               waiting and failed jobs
 */

use App\Models\Artist;
use App\Models\User;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

// Before anything else. What the configuration says and where the connection really ended up must both be a test database.
$configured = (string) config('database.connections.'.config('database.default').'.database');
$isTest = fn (string $name): bool => str_starts_with($name, 'fanvoy_test');
if ($app->configurationIsCached() || ! $isTest($configured) || ! $isTest((string) DB::scalar('select current_database()'))) {
    fwrite(STDERR, "Refused: this is not a fanvoy_test database, or the configuration is cached.\n");
    exit(2);
}

$arguments = array_slice($argv, 2);
$answer = match ($argv[1] ?? '') {
    'prepare' => (function () use ($arguments): array {
        if (Artisan::call('migrate:fresh', ['--seed' => true, '--force' => true]) !== 0) {
            fwrite(STDERR, Artisan::output());
            exit(1);
        }
        Artist::query()->create(['name' => $arguments[0], 'genres' => []]);

        return ['prepared' => true];
    })(),
    'stored' => array_keys(array_filter(
        User::query()->toBase()->where('email', $arguments[0])->get()->map(fn (stdClass $row): array => (array) $row)->first() ?? [],
        fn (mixed $value): bool => $value !== null,
    )),
    'traces' => (function () use ($arguments): array {
        $found = [];
        foreach (DB::select("select tablename from pg_tables where schemaname = 'public'") as $table) {
            foreach ($arguments as $text) {
                $count = DB::scalar("select count(*) from \"{$table->tablename}\" as t where strpos(lower(t::text), lower(?)) > 0", [$text]);
                if ($count > 0) {
                    $found[$table->tablename] = ($found[$table->tablename] ?? 0) + $count;
                }
            }
        }

        return $found;
    })(),
    'jobs' => ['waiting' => DB::table('jobs')->count(), 'failed' => DB::table('failed_jobs')->count()],
    default => exit(1),
};
echo 'RESULT '.json_encode($answer), PHP_EOL;
