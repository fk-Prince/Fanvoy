<?php

declare(strict_types=1);

namespace Tests\Feature\Foundation;

use App\Domain\Admin\Health;
use App\Models\Admin;
use App\Models\User;
use App\Support\ProductionCheck;
use Database\Seeders\DemoConcertSeeder;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProductionCheckTest extends TestCase
{
    /** @var array<string, string> */
    private array $secrets = [];

    /** A server as it should be, as far as a test can make one. Nothing listens for live updates here. */
    protected function setUp(): void
    {
        parent::setUp();
        foreach (['suspension', 'site', 'live-secret', 'live-key', 'database'] as $name) {
            $this->secrets[$name] = "{$name}-".Str::random(40);
        }
        $this->app->detectEnvironment(fn (): string => 'production');
        config([
            'app.debug' => false, 'app.url' => 'https://api.fanvoy.app', 'fanvoy.trusted_proxies' => ['127.0.0.1'],
            'session.driver' => 'database', 'session.secure' => true, 'session.encrypt' => true, 'session.http_only' => true, 'session.same_site' => 'strict',
            'fanvoy.admin.site_url' => 'https://admin.fanvoy.app', 'logging.default' => 'daily', 'logging.channels.daily.level' => 'warning',
            'fanvoy.safety.suspension_key' => $this->secrets['suspension'], 'fanvoy.admin.site_key' => $this->secrets['site'],
            'broadcasting.default' => 'reverb', 'broadcasting.connections.reverb.secret' => $this->secrets['live-secret'],
            'broadcasting.connections.reverb.key' => $this->secrets['live-key'],
            'broadcasting.connections.reverb.options' => ['host' => '127.0.0.1', 'port' => 9, 'scheme' => 'http'],
            'reverb.servers.reverb.host' => '127.0.0.1',
            'mail.default' => 'smtp', 'mail.mailers.smtp.host' => 'smtp.mail.fanvoy.app', 'mail.from.address' => 'hello@fanvoy.app',
            'cache.default' => 'database', 'queue.default' => 'database', 'hashing.bcrypt.rounds' => 10,
            'fanvoy.account_deletion' => true, 'fanvoy.identity.provider' => 'someone', 'fanvoy.push' => ['enabled' => true, 'access_token' => 'x'],
            'fanvoy.sign_in.google_client_ids' => ['x'],
        ]);
        Admin::query()->create(['name' => 'Mo Derator', 'email' => 'mo@fanvoy.app', 'password' => 'a long test password', 'role' => 'owner']);
        Health::beat();
    }

    /** @return array<string, string> level by name */
    private function levels(): array
    {
        Cache::forget('admin:health');

        return array_column(ProductionCheck::run(), 'level', 'name');
    }

    private function assertLevel(string $level, string $name, array $config): void
    {
        $before = array_map(config(...), array_combine(array_keys($config), array_keys($config)));
        config($config);
        $this->assertSame($level, $this->levels()[$name], $name.': '.json_encode($config));
        config($before);
    }

    public function test_a_good_server_has_no_problems(): void
    {
        $levels = $this->levels();
        // These depend on the computer that runs the tests.
        unset($levels['live_answers'], $levels['disk'], $levels['password_time'], $levels['database_password']);
        $this->assertSame([], array_filter($levels, fn (string $level): bool => $level !== ProductionCheck::PASS));
    }

    public function test_sessions_must_be_in_the_database(): void
    {
        $this->assertLevel(ProductionCheck::PASS, 'session_store', ['session.driver' => 'database']);
        $this->assertLevel(ProductionCheck::PROBLEM, 'session_store', ['session.driver' => 'file']);
    }

    public function test_every_sentence_exists_and_none_holds_a_secret(): void
    {
        $look = function (): void {
            foreach (ProductionCheck::run() as ['name' => $name, 'text' => $text]) {
                $this->assertStringNotContainsString('production.', $text, $name);
                $this->assertDoesNotMatchRegularExpression('/(^|\s):[a-z]/', $text, $name);
            }
            Artisan::call('fanvoy:production-check');
            foreach ([...$this->secrets, config('app.key'), config('database.connections.pgsql.password')] as $secret) {
                blank($secret) || $this->assertStringNotContainsString((string) $secret, Artisan::output());
            }
        };
        $look();
        $this->secrets = ['same' => 'the-same-text-everywhere'];
        config([
            'app.debug' => true, 'app.url' => 'http://localhost', 'session.secure' => null, 'session.encrypt' => false, 'fanvoy.admin.site_url' => '',
            'fanvoy.trusted_proxies' => ['*'], 'mail.default' => 'log', 'mail.from.address' => 'x', 'broadcasting.default' => 'null', 'queue.default' => 'sync',
            'cache.default' => 'array', 'hashing.bcrypt.rounds' => 4, 'fanvoy.account_deletion' => false, 'fanvoy.identity.provider' => null,
            'fanvoy.push.enabled' => false, 'fanvoy.sign_in.google_client_ids' => [], 'filesystems.disks.supabase.key' => 'the-same-text-everywhere',
            ...array_fill_keys(['fanvoy.safety.suspension_key', 'fanvoy.admin.site_key', 'broadcasting.connections.reverb.secret', 'broadcasting.connections.reverb.key'], 'the-same-text-everywhere'),
        ]);
        $look();
    }

    public function test_the_command_fails_while_there_is_a_problem(): void
    {
        // Nothing listens on port 9.
        $this->artisan('fanvoy:production-check')->expectsOutputToContain(__('production.checks.live_answers.fix'))->assertFailed()->run();
        $door = stream_socket_server('tcp://127.0.0.1:0');
        config(['broadcasting.connections.reverb.options.port' => (int) Str::afterLast(stream_socket_get_name($door, false), ':'), 'fanvoy.chat.minimum_free_bytes' => 1]);
        Cache::forget('admin:health');
        $this->artisan('fanvoy:production-check')->assertSuccessful()->run();
        // Warnings alone do not stop a deployment: these are for the owner to decide.
        config(['fanvoy.account_deletion' => false, 'fanvoy.identity.provider' => null, 'fanvoy.push.enabled' => false, 'fanvoy.trusted_proxies' => []]);
        $this->artisan('fanvoy:production-check')->expectsOutputToContain(__('production.checks.account_deletion.fix'))->assertSuccessful()->run();
        fclose($door);
    }

    public function test_what_depends_on_the_computer_comes_from_the_settings(): void
    {
        config(['fanvoy.chat.minimum_free_bytes' => 1]);
        $this->assertLevel(ProductionCheck::PASS, 'disk', ['fanvoy.production_check.disk_warning_megabytes' => 0]);
        $this->assertLevel(ProductionCheck::WARNING, 'disk', ['fanvoy.production_check.disk_warning_megabytes' => PHP_INT_MAX]);
        $this->assertLevel(ProductionCheck::WARNING, 'password_time', ['fanvoy.production_check.password_milliseconds' => ['least' => 100_000, 'most' => 200_000]]);
        $this->assertLevel(ProductionCheck::PASS, 'password_time', ['fanvoy.production_check.password_milliseconds' => ['least' => 0, 'most' => 200_000]]);
        $this->assertLevel(ProductionCheck::PROBLEM, 'php_memory', ['fanvoy.production_check.php_memory_megabytes' => 100_000]);
        DB::table('jobs')->insert(['queue' => 'default', 'payload' => '{}', 'attempts' => 0, 'available_at' => now()->subMinutes(6)->getTimestamp(), 'created_at' => now()->subMinutes(6)->getTimestamp()]);
        $this->assertLevel(ProductionCheck::PASS, 'queue_worker', ['fanvoy.production_check.queue_wait_minutes' => 7]);
    }

    public function test_settings_that_are_not_safe(): void
    {
        foreach ([
            ['debug', ['app.debug' => true]],
            ['address', ['app.url' => 'http://api.fanvoy.app']], ['address', ['app.url' => 'https://localhost']], ['address', ['app.url' => 'https://203.0.113.5']],
            ['proxies_refused', ['fanvoy.trusted_proxies' => ['*']]],
            ['cookies', ['session.secure' => null]], ['cookies', ['session.secure' => false]], ['cookies', ['session.same_site' => 'none']],
            ['admin_address', ['fanvoy.admin.site_url' => 'http://localhost:3000']],
            ['app_key', ['app.key' => 'base64:c2hvcnQ=']], ['app_key', ['app.key' => null]],
            ['suspension_key', ['fanvoy.safety.suspension_key' => null]], ['admin_site_key', ['fanvoy.admin.site_key' => 'short']],
            ['reverb_app_secret', ['broadcasting.connections.reverb.secret' => 'short']],
            ['secrets_differ', ['fanvoy.admin.site_key' => $this->secrets['suspension']]],
            ['mailer', ['mail.default' => 'log']], ['mailer', ['mail.default' => 'array']], ['mailer', ['mail.default' => 'failover']], ['mailer', ['mail.default' => 'unknown']],
            ['mail_from', ['mail.from.address' => 'no-reply@example.com']], ['mail_from', ['mail.from.address' => null]],
            ['broadcasting', ['broadcasting.default' => 'null']], ['live_scheme', ['broadcasting.connections.reverb.options.host' => 'live.fanvoy.app']],
            ['live_connections', ['reverb.apps.apps.0.max_connections' => 5000]], ['live_events', ['reverb.apps.apps.0.accept_client_events_from' => 'all']],
            ['password_rounds', ['hashing.bcrypt.rounds' => 4]],
            ['cache', ['cache.default' => 'array']], ['queue', ['queue.default' => 'sync']],
            ['database_encrypted', ['database.connections.pgsql.host' => 'db.fanvoy.app']],
            ['supabase', ['filesystems.disks.supabase.key' => 'x']],
        ] as [$name, $config]) {
            $this->assertLevel(ProductionCheck::PROBLEM, $name, $config);
        }
        $this->app->detectEnvironment(fn (): string => 'local');
        $this->assertSame(ProductionCheck::PROBLEM, $this->levels()['environment']);
    }

    public function test_what_is_in_the_database(): void
    {
        $this->app->detectEnvironment(fn (): string => 'testing');
        $this->seed(DemoConcertSeeder::class);
        User::factory()->create(['email' => 'someone@example.com']);
        Admin::query()->update(['deactivated_at' => now()]);
        DB::table('jobs')->insert(['queue' => 'default', 'payload' => '{}', 'attempts' => 0, 'available_at' => now()->subMinutes(6)->getTimestamp(), 'created_at' => now()->subMinutes(6)->getTimestamp()]);
        $this->travel(4)->minutes();
        $levels = $this->levels();
        $this->assertSame(
            ['demo_concerts' => 'problem', 'test_accounts' => 'warning', 'owner' => 'warning', 'queue_worker' => 'problem', 'scheduler' => 'problem', 'migrations' => 'pass'],
            array_merge(array_flip(['demo_concerts', 'test_accounts', 'owner', 'queue_worker', 'scheduler', 'migrations']), array_intersect_key($levels, array_flip(['demo_concerts', 'test_accounts', 'owner', 'queue_worker', 'scheduler', 'migrations']))),
        );
        DB::table('migrations')->orderByDesc('id')->limit(1)->delete();
        $this->assertSame(ProductionCheck::PROBLEM, $this->levels()['migrations']);
    }
}
