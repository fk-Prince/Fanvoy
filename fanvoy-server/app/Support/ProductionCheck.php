<?php

declare(strict_types=1);

namespace App\Support;

use App\Domain\Admin\Health;
use App\Http\Middleware\TrustedProxies;
use Closure;
use Illuminate\Support\Facades\DB;

/** What software can check of docs/GOING-LIVE.md. The sentences are in lang/en/production.php and never hold a value of a secret. */
final class ProductionCheck
{
    public const string PASS = 'pass';

    public const string WARNING = 'warning';

    public const string PROBLEM = 'problem';

    private const int SHORTEST_SECRET = 32;

    /** Reverb's own key is public, and this only keeps strangers from guessing it. */
    private const int SHORTEST_PUBLIC_KEY = 16;

    /** More than this needs the PHP extension "uv", see config/reverb.php. */
    private const int CONNECTIONS_WITHOUT_UV = 1000;

    private const array EXTENSIONS = ['ctype', 'curl', 'fileinfo', 'gd', 'intl', 'mbstring', 'openssl', 'pdo_pgsql'];

    private const int MEGABYTE = 1024 * 1024;

    /** @var list<array{level: string, name: string, text: string}> */
    private array $results = [];

    /** @return list<array{level: string, name: string, text: string}> */
    public static function run(): array
    {
        $check = new self;
        $check->addresses();
        $check->secrets();
        $check->mail();
        $check->live();
        $check->php();
        $check->files();
        $check->database();
        $check->choices();

        return $check->results;
    }

    private function addresses(): void
    {
        $this->say('environment', app()->isProduction());
        $this->say('debug', config('app.debug') === false);
        $this->say('address', self::isPublicHttps((string) config('app.url')));
        $refused = TrustedProxies::refused();
        $this->say('proxies_refused', $refused === [], with: ['entries' => implode(', ', $refused)]);
        $this->say('proxies', TrustedProxies::accepted() !== [], self::WARNING, ['entries' => implode(', ', TrustedProxies::accepted())]);
        $this->say('cookies', config('session.secure') === true && config('session.http_only') === true && in_array(config('session.same_site'), ['lax', 'strict'], true));
        $this->say('sessions', config('session.encrypt') === true, self::WARNING);
        // Signing a moderator out everywhere deletes rows of this table, which no other driver has.
        $this->say('session_store', config('session.driver') === 'database');
        $this->say('admin_address', self::isPublicHttps((string) config('fanvoy.admin.site_url')));
        $this->say('log', ! in_array(config('logging.default'), [null, 'null'], true), self::WARNING);
        $this->say('log_level', config('logging.channels.'.config('logging.default').'.level') !== 'debug', self::WARNING);
    }

    private function secrets(): void
    {
        $key = (string) config('app.key');
        $bytes = str_starts_with($key, 'base64:') ? (string) base64_decode(substr($key, 7), true) : $key;
        $this->say('app_key', strlen($bytes) === 32);
        $secrets = [
            'APP_KEY' => $key,
            'SUSPENSION_KEY' => (string) config('fanvoy.safety.suspension_key'),
            'ADMIN_SITE_KEY' => (string) config('fanvoy.admin.site_key'),
            'REVERB_APP_SECRET' => (string) config('broadcasting.connections.reverb.secret'),
            'REVERB_APP_KEY' => (string) config('broadcasting.connections.reverb.key'),
            'DB_PASSWORD' => (string) config('database.connections.'.config('database.default').'.password'),
        ];
        foreach (['SUSPENSION_KEY', 'ADMIN_SITE_KEY', 'REVERB_APP_SECRET'] as $name) {
            $this->say(strtolower($name), strlen($secrets[$name]) >= self::SHORTEST_SECRET, with: ['length' => self::SHORTEST_SECRET]);
        }
        $this->say('live_key', strlen($secrets['REVERB_APP_KEY']) >= self::SHORTEST_PUBLIC_KEY, with: ['length' => self::SHORTEST_PUBLIC_KEY]);
        $this->say('database_password', strlen($secrets['DB_PASSWORD']) >= self::SHORTEST_PUBLIC_KEY, self::WARNING, ['length' => self::SHORTEST_PUBLIC_KEY]);

        $filled = array_filter($secrets, fn (string $secret): bool => $secret !== '');
        $same = array_keys(array_filter($filled, fn (string $secret): bool => count(array_keys($filled, $secret, true)) > 1));
        $this->say('secrets_differ', $same === [], with: ['names' => implode(', ', $same)]);
    }

    private function mail(): void
    {
        $mailer = (string) config('mail.default');
        // With "failover" a code would end up in the log as soon as the mail service is away.
        $used = [$mailer, ...(array) config("mail.mailers.{$mailer}.mailers", [])];
        $transports = array_map(fn (string $name): mixed => config("mail.mailers.{$name}.transport"), $used);
        $this->say('mailer', array_intersect($transports, ['log', 'array', null]) === []);
        $isLocal = in_array('smtp', $transports, true) && blank(config('mail.mailers.smtp.url')) && in_array(config('mail.mailers.smtp.host'), ['127.0.0.1', 'localhost', null, ''], true);
        $this->say('mail_host', ! $isLocal, self::WARNING);
        $from = (string) config('mail.from.address');
        $this->say('mail_from', filter_var($from, FILTER_VALIDATE_EMAIL) !== false && ! self::isExample((string) substr(strrchr($from, '@') ?: '', 1)));
    }

    private function live(): void
    {
        $this->say('broadcasting', config('broadcasting.default') === 'reverb');
        $options = config('broadcasting.connections.reverb.options');
        // On the same computer nobody can listen in between.
        $this->say('live_scheme', ($options['scheme'] ?? null) === 'https' || in_array($options['host'] ?? null, ['127.0.0.1', 'localhost', '::1'], true));
        $app = config('reverb.apps.apps.0');
        $this->say('live_events', ($app['accept_client_events_from'] ?? null) === 'none');
        // Phones send no fixed origin, so "*" is right for them. What protects people is that every channel is private.
        $this->pass(in_array('*', $app['allowed_origins'] ?? [], true) ? 'live_origins_open' : 'live_origins_limited');
        $this->say('live_limit', $app['rate_limiting']['enabled'] ?? false);
        $most = (int) ($app['max_connections'] ?? 0);
        $this->say('live_connections', $most > 0 && ($most < self::CONNECTIONS_WITHOUT_UV || extension_loaded('uv')), with: ['most' => $most]);
        $this->say('live_door', ! in_array(config('reverb.servers.reverb.host'), ['0.0.0.0', '::'], true), self::WARNING);
    }

    private function php(): void
    {
        $missing = array_filter(self::EXTENSIONS, fn (string $name): bool => ! extension_loaded($name));
        $this->say('php_extensions', $missing === [], with: ['names' => implode(', ', $missing)]);
        $video = config('fanvoy.chat.maximum_video_bytes');
        $form = $video + config('fanvoy.chat.maximum_photo_bytes');
        $this->say('php_upload', self::bytes('upload_max_filesize') >= $video, with: ['needed' => self::megabytes($video)]);
        $this->say('php_post', self::bytes('post_max_size') > $form, with: ['needed' => self::megabytes($form) + 2]);
        $memory = self::bytes('memory_limit');
        $this->say('php_memory', $memory >= config('fanvoy.production_check.php_memory_megabytes') * self::MEGABYTE, with: ['needed' => config('fanvoy.production_check.php_memory_megabytes')]);
        $this->say('php_traces', filter_var(ini_get('zend.exception_ignore_args'), FILTER_VALIDATE_BOOLEAN));

        $rounds = (int) config('hashing.bcrypt.rounds');
        $isBcrypt = config('hashing.driver') === 'bcrypt';
        // Above 15 one takes seconds, and measuring it would too.
        $this->say('password_rounds', $isBcrypt && $rounds >= 10 && $rounds <= 15, with: ['rounds' => $rounds]);
        if ($isBcrypt && $rounds >= 10 && $rounds <= 15) {
            $start = hrtime(true);
            password_hash('only for measuring', PASSWORD_BCRYPT, ['cost' => $rounds]);
            $milliseconds = (int) ((hrtime(true) - $start) / 1_000_000);
            ['least' => $least, 'most' => $most] = config('fanvoy.production_check.password_milliseconds');
            $this->say('password_time', $milliseconds >= $least && $milliseconds <= $most, self::WARNING, ['milliseconds' => $milliseconds, 'rounds' => $rounds, 'least' => $least, 'most' => $most]);
        }
    }

    private function files(): void
    {
        $folders = ['storage/app/private', 'storage/framework', 'storage/logs', 'bootstrap/cache'];
        $closed = array_filter($folders, fn (string $path): bool => ! is_dir(base_path($path)) || ! is_writable(base_path($path)));
        $this->say('folders', $closed === [], with: ['names' => implode(', ', $closed)]);
        $free = MediaFiles::freeBytes();
        $least = config('fanvoy.chat.minimum_free_bytes');
        if ($free === null || $free < $least) {
            $this->say('disk', false, with: ['free' => $free === null ? '?' : self::megabytes($free), 'least' => self::megabytes($least)]);
        } else {
            $this->say('disk', self::megabytes($free) >= config('fanvoy.production_check.disk_warning_megabytes'), self::WARNING, ['free' => self::megabytes($free), 'least' => self::megabytes($least)]);
        }
        // The bucket has a name of its own accord.
        $missing = array_diff(MediaFiles::missing(), ['SUPABASE_BUCKET']);
        $this->say('supabase', $missing === [] || count($missing) === 4, with: ['names' => implode(', ', $missing)]);
        if (MediaFiles::isOn()) {
            $this->say('supabase_works', rescue(fn (): bool => MediaFiles::health()['ok'], false, false));
        }
    }

    private function database(): void
    {
        $name = config('database.default');
        $this->say('database_kind', $name === 'pgsql');
        $isHere = in_array(config("database.connections.{$name}.host"), ['127.0.0.1', 'localhost', '::1'], true);
        $this->say('database_encrypted', $isHere || in_array(config("database.connections.{$name}.sslmode"), ['require', 'verify-ca', 'verify-full'], true));
        $this->say('cache', ! in_array(config('cache.default'), ['array', 'null', null], true));
        $this->say('queue', ! in_array(config('queue.default'), ['sync', 'null', 'deferred', 'background', null], true));

        $health = Health::get();
        $this->say('database', $health['database']);
        $this->say('live_answers', $health['live']);
        if (! $health['database']) {
            return;
        }
        $waiting = self::look(self::migrationsWaiting(...));
        $this->say('migrations', $waiting === 0, with: ['count' => $waiting ?? '?']);
        if ($waiting !== 0) {
            return;
        }
        $this->say('scheduler', $health['scheduler']['ok']);
        $this->say('queue_failed', $health['queue']['failed'] === 0, self::WARNING, ['count' => $health['queue']['failed'] ?? '?']);
        if (config('queue.default') === 'database') {
            $minutes = config('fanvoy.production_check.queue_wait_minutes');
            $this->say('queue_worker', self::look(fn (): bool => DB::table(config('queue.connections.database.table'))
                ->whereNull('reserved_at')->where('available_at', '<', now()->subMinutes($minutes)->getTimestamp())->doesntExist()) === true, with: ['minutes' => $minutes]);
        }
        // Both kinds of address belong to nobody. DemoConcertSeeder gives its concerts such a link.
        $concerts = self::look(fn (): int => DB::table('concerts')->where('official_url', 'like', 'https://example.com/%')->count());
        $this->say('demo_concerts', $concerts === 0, with: ['count' => $concerts ?? '?']);
        $people = self::look(fn (): int => DB::table('users')->whereRaw("email ~* '@(.*\\.)?example\\.(com|org|net)$'")->count());
        $this->say('test_accounts', $people === 0, self::WARNING, ['count' => $people ?? '?']);
        $owners = self::look(fn (): int => DB::table('admins')->where('role', 'owner')->whereNull('deactivated_at')->count());
        $this->say('owner', (int) $owners > 0, self::WARNING);
    }

    private function choices(): void
    {
        $this->say('account_deletion', config('fanvoy.account_deletion') === true, self::WARNING);
        $this->say('identity', filled(config('fanvoy.identity.provider')), self::WARNING);
        $isPush = config('fanvoy.push.enabled') === true;
        $this->say('push', $isPush, self::WARNING);
        if ($isPush) {
            $this->say('push_token', filled(config('fanvoy.push.access_token')), self::WARNING);
        }
        $this->say('providers', config('fanvoy.sign_in.google_client_ids') !== [] || config('fanvoy.sign_in.apple_client_ids') !== [], self::WARNING);
    }

    /** @param array<string, int|string> $with */
    private function say(string $name, bool $isGood, string $otherwise = self::PROBLEM, array $with = []): void
    {
        $this->results[] = $isGood
            ? ['level' => self::PASS, 'name' => $name, 'text' => __("production.checks.{$name}.pass", $with)]
            : ['level' => $otherwise, 'name' => $name, 'text' => __("production.checks.{$name}.fix", $with)];
    }

    private function pass(string $name): void
    {
        $this->say($name, true);
    }

    /** Null when it could not be found out. */
    private static function look(Closure $look): mixed
    {
        return rescue($look, null, false);
    }

    private static function migrationsWaiting(): int
    {
        $migrator = app('migrator');
        $files = array_keys($migrator->getMigrationFiles(database_path('migrations')));

        return $migrator->repositoryExists() ? count(array_diff($files, $migrator->getRepository()->getRan())) : count($files);
    }

    private static function isPublicHttps(string $address): bool
    {
        $host = (string) parse_url($address, PHP_URL_HOST);

        return parse_url($address, PHP_URL_SCHEME) === 'https' && str_contains($host, '.') && ! self::isExample($host)
            && filter_var($host, FILTER_VALIDATE_IP) === false;
    }

    private static function isExample(string $host): bool
    {
        return $host === '' || preg_match('/(^|\.)(example\.(com|org|net)|localhost|local|test|invalid)$/i', $host) === 1;
    }

    /** Of a PHP setting such as "62M". No limit counts as the most there can be. */
    private static function bytes(string $setting): int
    {
        $bytes = ini_parse_quantity((string) ini_get($setting));

        return $bytes < 0 || ($bytes === 0 && $setting === 'post_max_size') ? PHP_INT_MAX : $bytes;
    }

    private static function megabytes(int $bytes): int
    {
        return intdiv($bytes, self::MEGABYTE);
    }
}
