<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Domain\Admin\LoggedErrors;
use App\Models\Report;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;

/** What the server never tells an admin, whatever address they open. */
class PrivacyTest extends AdminApiTestCase
{
    use FillsDatabase;

    public function test_no_get_answer_contains_a_secret(): void
    {
        $this->fill();
        $media = Report::query()->whereNotNull('media_poster_path')->sole()->id;
        $paths = [...array_column($this->addresses(), 0), "/report-media/{$media}", "/report-media/{$media}/still"];
        $routes = [];
        foreach ([$this->owner, $this->moderator] as $admin) {
            foreach ($paths as $path) {
                $answer = $this->admins($admin, 'GET', $path);
                if ($answer->getStatusCode() === 403) {
                    $this->assertSame('moderator', $admin->role);

                    continue;
                }
                $body = str_starts_with($path, '/report-media') ? $answer->streamedContent() : (string) $answer->assertOk()->getContent();
                $all = $body."\n".$answer->headers;
                // Whoever reported something is a person like any other, but no report, decision or number may point at them.
                $this->assertStringNotContainsStringIgnoringCase('byReporter', $body, $path);
                $isAboutPeople = str_starts_with($path, '/people') || str_starts_with($path, '/groups');
                foreach ($isAboutPeople ? array_diff_key($this->secrets, ['who reported' => 1, 'reporter id' => 1]) : $this->secrets as $what => $secret) {
                    $this->assertStringNotContainsString($secret, $all, "{$what} in {$path}");
                }
                $routes[Route::current()->uri()] = true;
            }
        }
        // The deleted person and the invitation are there, only without what must not be.
        $this->assertStringContainsString('deleted-user-', (string) $this->admins($this->moderator, 'GET', '/suspended')->getContent());
        $this->assertStringContainsString('invited@example.com', (string) $this->admins($this->owner, 'GET', '/log')->getContent());
        $this->assertStringNotContainsString('invited@example.com', (string) $this->admins($this->moderator, 'GET', '/log')->getContent());

        // A new address must be added to the list above.
        foreach (Route::getRoutes() as $route) {
            if (str_starts_with($route->uri(), 'api/admin/') && in_array('GET', $route->methods(), true) && $route->uri() !== 'api/admin/v1/invitations/{code}') {
                $this->assertArrayHasKey($route->uri(), $routes);
            }
        }
    }

    public function test_media_and_messages_that_nobody_reported_cannot_be_opened(): void
    {
        $this->fill();
        $text = Report::query()->where('target_type', 'user')->first()->id;
        $unreported = DB::table('messages')->where('media_path', 'chat/unreported.jpg')->value('id');
        foreach ([$unreported, $this->photo->id, $text, (string) Str::uuid(), 'x', '..%2Fchat'] as $id) {
            $this->assertCode('not_found', $this->admins($this->owner, 'GET', "/report-media/{$id}")->assertNotFound());
            $this->assertCode('not_found', $this->admins($this->owner, 'GET', "/report-media/{$id}/still")->assertNotFound());
        }
        foreach (["/reports/message/{$unreported}", "/reports/user/{$this->mia->id}", '/reports/user/x', '/reports/venue/x', "/reports/user/{$this->mia->id}?page=1", '/reports/user/a%00b'] as $path) {
            $this->assertCode('not_found', $this->admins($this->owner, 'GET', $path)->assertNotFound());
        }
        // The framework refuses this one before any address is looked for.
        $this->admins($this->owner, 'GET', '/reports/user/%FF')->assertStatus(400);
    }

    public function test_a_person_never_shows_whom_they_reported(): void
    {
        $this->fill();
        $reporter = DB::table('reports')->where('target_type', 'app')->value('reporter_id');
        $detail = $this->admins($this->owner, 'GET', "/people/{$reporter}")->json();
        $this->assertSame([[], [], 0], [$detail['reports'], $detail['decisions'], $detail['openReports']]);
        // Ana answers for a message, a video and the group. Ben, whose words stand next to hers, only for the report about himself.
        $of = fn (string $id): array => collect($this->admins($this->owner, 'GET', "/people/{$id}")->json('reports'))->map(fn (array $r): string => $r['type'])->sort()->values()->all();
        $this->assertSame(['group', 'message', 'message', 'user'], $of($this->ana->id));
        $this->assertSame(['user'], $of($this->ben->id));
        $this->assertSame([], $of($this->mia->id));
    }

    public function test_the_log_is_only_counted(): void
    {
        $this->travelTo('2026-12-28 12:00:00');
        $dir = storage_path('framework/testing/log-'.Str::random(6));
        mkdir($dir, recursive: true);
        config(['logging.default' => 'counted', 'logging.channels.counted' => ['driver' => 'daily', 'path' => "{$dir}/laravel.log"]]);
        try {
            $this->assertSame(0, LoggedErrors::inOneDay());
            file_put_contents("{$dir}/laravel-2026-12-27.log", "[2026-12-27 11:59:59] local.ERROR: too old\n[2026-12-27 12:00:01] local.ERROR: one\n#0 a line of a trace [2026-12-27 13:00:00] local.ERROR: no\n");
            file_put_contents("{$dir}/laravel-2026-12-28.log", "[2026-12-28 01:00:00] local.WARNING: no\n[2026-12-28 01:00:01] production.CRITICAL: SECRET-IN-LOG\n");
            $this->assertSame(2, LoggedErrors::inOneDay());
            Cache::flush();
            $answer = $this->admins($this->admin(), 'GET', '/health')->assertJsonPath('errors24h', 2);
            $this->assertStringNotContainsString('SECRET-IN-LOG', (string) $answer->getContent());
            config(['logging.channels.counted' => ['driver' => 'stack', 'channels' => ['one', 'stderr']], 'logging.channels.one' => ['driver' => 'single', 'path' => "{$dir}/laravel-2026-12-28.log"]]);
            $this->assertSame(1, LoggedErrors::inOneDay());
            config(['logging.default' => 'stderr']);
            $this->assertNull(LoggedErrors::inOneDay());
        } finally {
            array_map(unlink(...), glob("{$dir}/*"));
            rmdir($dir);
        }
    }
}
