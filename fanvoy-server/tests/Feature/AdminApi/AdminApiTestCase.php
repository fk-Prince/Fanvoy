<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Domain\Admin\Sessions;
use App\Domain\Safety\Reporting;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Group;
use App\Models\Message;
use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

abstract class AdminApiTestCase extends TestCase
{
    protected const string PASSWORD = 'a long test password';

    protected const string SITE_KEY = 'only-for-tests-only-for-tests-only-for-tests';

    /** @var array<string, string> tokens by admin id */
    private array $tokens = [];

    protected function admin(string $role = 'moderator', ?string $email = null): Admin
    {
        return Admin::query()->create(['name' => 'Mo Derator', 'email' => $email ?? Str::lower(Str::random(8)).'@example.com', 'password' => self::PASSWORD, 'role' => $role]);
    }

    protected function tokenOf(Admin $admin): string
    {
        return $this->tokens[$admin->id] ??= Sessions::start($admin)['token'];
    }

    /** Calls the admin API as this admin, or without a token with null. */
    protected function admins(?Admin $as, string $method, string $path, array $body = [], array $headers = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withoutToken()->json($method, '/api/admin/v1'.$path, $body, [...$headers, ...($as === null ? [] : ['Authorization' => 'Bearer '.$this->tokenOf($as)])]);
    }

    /** As the website sends it for one of its visitors. */
    protected function visitor(string $ip): array
    {
        config(['fanvoy.admin.site_key' => self::SITE_KEY]);

        return ['X-Fanvoy-Site-Key' => self::SITE_KEY, 'X-Fanvoy-Visitor' => $ip];
    }

    protected function report(User $by, string $type, string $id, string $reason = 'spam', string $details = ''): void
    {
        Reporting::store($by, new ReportTarget($type, $id), $reason, $details);
    }

    protected function message(Group $group, User $sender, string $text, array $fields = []): Message
    {
        return Message::query()->create([
            'id' => (string) Str::uuid(), 'group_id' => $group->id, 'sender_id' => $sender->id, 'text' => $text, 'sent_at' => now(), ...$fields,
        ]);
    }

    /** @param array<string, string> $fields */
    protected function assertInvalid(array $fields, TestResponse $response): void
    {
        $response->assertStatus(422)->assertExactJson(['error' => ['code' => 'invalid', 'fields' => $fields]]);
    }
}
