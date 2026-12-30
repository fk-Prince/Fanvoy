<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Domain\Admin\Sessions;
use App\Models\Admin;
use App\Models\AdminToken;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

class SessionTest extends AdminApiTestCase
{
    private function signIn(string $email, string $password = self::PASSWORD, array $headers = []): TestResponse
    {
        return $this->admins(null, 'POST', '/sign-in', ['email' => $email, 'password' => $password], $headers);
    }

    private function with(string $token, string $method, string $path, array $body = []): TestResponse
    {
        return $this->withoutToken()->json($method, '/api/admin/v1'.$path, $body, ['Authorization' => "Bearer {$token}"]);
    }

    public function test_signing_in_and_out(): void
    {
        $this->freezeSecond();
        $admin = $this->admin('owner', 'mo@example.com');
        $answer = $this->signIn('MO@example.com')->assertOk();
        $token = $answer->json('token');
        $me = ['id' => $admin->id, 'name' => 'Mo Derator', 'email' => 'mo@example.com', 'role' => 'owner'];
        $answer->assertExactJson(['token' => $token, 'expiresAt' => now()->addHours(12)->format('Y-m-d\TH:i:s.v\Z'), 'admin' => $me]);
        $this->with($token, 'GET', '/me')->assertOk()->assertExactJson($me);
        // Only a hash is stored.
        $this->assertSame([hash('sha256', $token)], DB::table('admin_tokens')->pluck('token_hash')->all());
        $this->with($token, 'POST', '/sign-out')->assertNoContent();
        $this->assertCode('not_signed_in', $this->with($token, 'GET', '/me')->assertStatus(401));
    }

    public function test_an_unknown_address_a_wrong_password_and_a_deactivated_admin_look_the_same(): void
    {
        $this->admin(email: 'mo@example.com');
        $this->admin(email: 'gone@example.com')->update(['deactivated_at' => now()]);
        foreach ([['mo@example.com', 'wrong password'], ['nobody@example.com', self::PASSWORD], ['gone@example.com', self::PASSWORD], ['mo@example.com', self::PASSWORD.' '], ['mo@example.com', self::PASSWORD."\0"], ['mo@example.com', str_repeat('x', 5000)]] as [$email, $password]) {
            $this->assertCode('credentials_wrong', $this->signIn($email, $password)->assertStatus(422));
        }
        $this->assertSame(0, AdminToken::query()->count());
    }

    public function test_bad_input(): void
    {
        $this->assertInvalid(['email' => 'required', 'password' => 'required'], $this->admins(null, 'POST', '/sign-in'));
        $this->assertInvalid(['email' => 'required', 'password' => 'required'], $this->admins(null, 'POST', '/sign-in', ['email' => ['x'], 'password' => ['x' => 1]]));
        $this->assertInvalid(['email' => 'not_valid'], $this->signIn(str_repeat('x', 300)));
        $this->assertInvalid(['email' => 'not_valid'], $this->signIn("a\0b@example.com"));
    }

    public function test_a_session_ends_after_twelve_hours_and_after_two_without_use(): void
    {
        $idle = $this->signIn($this->admin()->email)->json('token');
        $busy = $this->signIn($this->admin()->email)->json('token');
        for ($i = 0; $i < 7; $i++) {
            $this->travel(100)->minutes();
            $this->with($busy, 'GET', '/me')->assertOk();
        }
        $this->assertCode('not_signed_in', $this->with($idle, 'GET', '/me'));
        $this->travel(19)->minutes();
        $this->with($busy, 'GET', '/me')->assertOk();
        $this->travel(2)->minutes();
        $this->assertCode('not_signed_in', $this->with($busy, 'GET', '/me'));

        $late = $this->signIn(Admin::query()->first()->email)->json('token');
        $this->travel(121)->minutes();
        $this->assertCode('not_signed_in', $this->with($late, 'GET', '/me'));
        Sessions::erase();
        $this->assertSame(0, AdminToken::query()->count());
    }

    public function test_every_address_needs_the_token_of_an_admin(): void
    {
        $person = User::factory()->create();
        $phone = $person->createToken('phone')->plainTextToken;
        $public = ['api/admin/v1/sign-in', 'api/admin/v1/invitations/{code}', 'api/admin/v1/invitations/{code}/accept'];
        $checked = 0;
        foreach (Route::getRoutes() as $route) {
            if (! str_starts_with($route->uri(), 'api/admin/') || in_array($route->uri(), $public, true)) {
                continue;
            }
            $path = Str::after((string) preg_replace('/\{\w+\}/', (string) Str::uuid(), $route->uri()), 'api/admin/v1');
            $method = $route->methods()[0];
            $this->assertCode('not_signed_in', $this->admins(null, $method, $path)->assertStatus(401));
            // The token of a phone, one that looks right, and other nonsense.
            foreach ([$phone, 'fva_'.bin2hex(random_bytes(32)), 'fva_', "fva_\0", 'x'] as $token) {
                $this->assertCode('not_signed_in', $this->with($token, $method, $path)->assertStatus(401));
            }
            $checked++;
        }
        $this->assertGreaterThan(25, $checked);
        // Nor does being signed in at the older pages open it: the website has tokens and nothing else.
        $this->actingAs($this->admin('owner'), 'admin');
        $this->assertCode('not_signed_in', $this->withoutToken()->getJson('/api/admin/v1/me'));
    }

    public function test_the_token_of_an_admin_does_not_open_the_app(): void
    {
        $token = $this->signIn($this->admin('owner')->email)->json('token');
        foreach (['/auth/session', '/profile', '/groups/mine', '/blocks', '/auth/sessions'] as $path) {
            $answer = $this->withoutToken()->getJson('/api/v1'.$path, ['Authorization' => "Bearer {$token}"]);
            $this->assertContains($answer->status(), [401, 404], $path);
        }
        $this->assertCode('not_signed_in', $this->withoutToken()->getJson('/api/v1/auth/session', ['Authorization' => "Bearer {$token}"]));
        $this->withoutToken()->get('/admin/reports', ['Authorization' => "Bearer {$token}"])->assertRedirect('/admin/sign-in');
    }

    public function test_changing_the_password_ends_the_other_sessions(): void
    {
        $admin = $this->admin(email: 'mo@example.com');
        [$here, $there] = [$this->signIn($admin->email)->json('token'), $this->signIn($admin->email)->json('token')];
        $other = $this->signIn($this->admin()->email)->json('token');
        DB::table('sessions')->insert(['id' => 'old-page', 'user_id' => $admin->id, 'payload' => '', 'last_activity' => 0]);
        $new = ' another long password ';

        $change = fn (mixed $current, mixed $password) => $this->with($here, 'PUT', '/me/password', ['currentPassword' => $current, 'newPassword' => $password]);
        $this->assertInvalid(['currentPassword' => 'required', 'newPassword' => 'required'], $change(null, ['x']));
        $this->assertInvalid(['newPassword' => 'too_short'], $change(self::PASSWORD, 'elevenchars'));
        // 25 letters of three bytes.
        $this->assertInvalid(['newPassword' => 'too_long'], $change(self::PASSWORD, str_repeat('語', 25)));
        $this->assertInvalid(['newPassword' => 'not_valid'], $change(self::PASSWORD, "zero\0zero\0zero"));
        $this->assertInvalid(['newPassword' => 'too_common'], $change(self::PASSWORD, 'mo@example.com'));
        $this->assertCode('credentials_wrong', $change('wrong password', $new));
        $this->with($there, 'GET', '/me')->assertOk();

        $change(self::PASSWORD, $new)->assertNoContent();
        $this->with($here, 'GET', '/me')->assertOk();
        $this->assertCode('not_signed_in', $this->with($there, 'GET', '/me'));
        $this->with($other, 'GET', '/me')->assertOk();
        $this->assertSame(0, DB::table('sessions')->count());
        $this->assertCode('credentials_wrong', $this->signIn($admin->email));
        // Never trimmed.
        $this->assertCode('credentials_wrong', $this->signIn($admin->email, trim($new)));
        $this->signIn($admin->email, $new)->assertOk();
    }

    public function test_the_current_password_cannot_be_guessed(): void
    {
        $admin = $this->admin();
        for ($i = 0; $i < 5; $i++) {
            $this->assertCode('credentials_wrong', $this->admins($admin, 'PUT', '/me/password', ['currentPassword' => "guess {$i}", 'newPassword' => 'another long password']));
        }
        $this->admins($admin, 'PUT', '/me/password', ['currentPassword' => self::PASSWORD, 'newPassword' => 'another long password'])
            ->assertStatus(429)->assertJsonPath('error.code', 'too_many_attempts');
    }

    public function test_a_session_does_not_begin_after_the_password_changed(): void
    {
        $admin = $this->admin();
        $asChecked = Admin::query()->find($admin->id);
        $admin->update(['password' => 'another long password']);
        $this->assertNull(Sessions::start($asChecked));
        $admin->update(['deactivated_at' => now()]);
        $this->assertNull(Sessions::start($admin->refresh()));
    }

    public function test_a_forgotten_password_is_replaced_with_the_command(): void
    {
        $admin = $this->admin('owner', 'mo@example.com');
        $other = $this->admin();
        $token = $this->signIn('mo@example.com')->json('token');
        DB::table('sessions')->insert(['id' => 'old-page', 'user_id' => $admin->id, 'payload' => '', 'last_activity' => 0]);
        [$ask, $repeat, $new] = [__('admin.command.password', ['length' => 12]), __('admin.command.repeat'), 'another long password'];
        $reset = fn (string $email) => $this->artisan('fanvoy:reset-admin-password', ['email' => $email]);

        // Refused, and nothing changes.
        $reset('nobody@example.com')->expectsOutputToContain(__('admin.command.reset.unknown'))->assertFailed()->run();
        foreach (['short', str_repeat('x', 73), 'mo@example.com', 'passwordpassword'] as $bad) {
            $reset('mo@example.com')->expectsQuestion($ask, $bad)->assertFailed()->run();
        }
        $reset('mo@example.com')->expectsQuestion($ask, $new)->expectsQuestion($repeat, 'something else')->assertFailed()->run();
        $this->with($token, 'GET', '/me')->assertOk();

        // Someone who forgot it has tried many times before.
        for ($i = 0; $i < 25; $i++) {
            $tried = $this->signIn('mo@example.com', 'wrong password', $this->visitor("10.8.{$i}.1"));
        }
        $tried->assertStatus(429);
        $reset(' MO@example.com ')->expectsQuestion($ask, $new)->expectsQuestion($repeat, $new)->doesntExpectOutputToContain($new)->assertSuccessful()->run();
        $this->assertCode('not_signed_in', $this->with($token, 'GET', '/me'));
        $this->assertSame(0, DB::table('sessions')->count());
        $this->assertCode('credentials_wrong', $this->signIn('mo@example.com'));
        $this->signIn('mo@example.com', $new)->assertOk()->assertJsonPath('admin.role', 'owner');
        $this->signIn($other->email)->assertOk();

        $admin->update(['deactivated_at' => now()]);
        $reset('mo@example.com')->expectsOutputToContain(__('admin.command.reset.deactivated'))->assertFailed()->run();
        $this->assertNotNull($admin->refresh()->deactivated_at);
    }

    public function test_five_tries_a_minute_and_how_long_to_wait(): void
    {
        $this->admin(email: 'mo@example.com');
        for ($i = 0; $i < 5; $i++) {
            $this->assertCode('credentials_wrong', $this->signIn('mo@example.com', 'wrong password'));
        }
        $wait = $this->signIn('mo@example.com')->assertStatus(429)->json('error.retryAfter');
        $this->assertTrue($wait > 0 && $wait <= 60);
        $this->travel($wait + 1)->seconds();
        $this->signIn('mo@example.com')->assertOk();
    }

    public function test_the_pages_at_admin_and_the_website_count_together(): void
    {
        $this->admin(email: 'mo@example.com');
        for ($i = 0; $i < 5; $i++) {
            $this->post('/admin/sign-in', ['email' => 'mo@example.com', 'password' => 'wrong password']);
        }
        $this->signIn('mo@example.com')->assertStatus(429);
    }

    public function test_visitors_of_the_website_have_their_own_limits(): void
    {
        $this->admin(email: 'mo@example.com');
        $guess = fn (array $headers) => $this->signIn('mo@example.com', 'wrong password', $headers);
        for ($i = 0; $i < 5; $i++) {
            $this->assertCode('credentials_wrong', $guess($this->visitor('203.0.113.7')));
        }
        $guess($this->visitor('203.0.113.7'))->assertStatus(429);
        $this->signIn('mo@example.com', headers: $this->visitor('203.0.113.8'))->assertOk();
    }

    public function test_only_the_website_can_say_who_its_visitor_is(): void
    {
        $this->admin(email: 'mo@example.com');
        $claims = [
            ['X-Fanvoy-Visitor' => '203.0.113.%d'],
            ['X-Forwarded-For' => '203.0.113.%d'],
            ['X-Fanvoy-Site-Key' => 'wrong', 'X-Fanvoy-Visitor' => '203.0.113.%d'],
            ['X-Fanvoy-Site-Key' => self::SITE_KEY, 'X-Fanvoy-Visitor' => 'nonsense %d'],
        ];
        foreach ([self::SITE_KEY, null] as $key) {
            foreach ($claims as $claim) {
                $this->visitor('203.0.113.1');
                config(['fanvoy.admin.site_key' => $key]);
                $this->travel(11)->minutes();
                for ($i = 0; $i < 6; $i++) {
                    $answer = $this->signIn('mo@example.com', 'wrong password', array_map(fn (string $v): string => sprintf($v, $i), $claim));
                }
                $answer->assertStatus(429);
            }
        }
        // A short key is as good as none.
        config(['fanvoy.admin.site_key' => 'short']);
        $this->travel(11)->minutes();
        for ($i = 0; $i < 6; $i++) {
            $answer = $this->signIn('mo@example.com', 'wrong password', ['X-Fanvoy-Site-Key' => 'short', 'X-Fanvoy-Visitor' => "203.0.113.{$i}"]);
        }
        $answer->assertStatus(429);
    }

    public function test_strangers_everywhere_do_not_lock_an_admin_out_of_a_known_network(): void
    {
        $this->admin(email: 'mo@example.com');
        $this->signIn('mo@example.com', headers: $this->visitor('198.51.100.1'))->assertOk();
        for ($i = 0; $i < 19; $i++) {
            $this->assertCode('credentials_wrong', $this->signIn('mo@example.com', 'wrong password', $this->visitor("10.8.{$i}.1")));
        }
        $this->signIn('mo@example.com', headers: $this->visitor('10.9.0.1'))->assertStatus(429);
        $this->signIn('mo@example.com', headers: $this->visitor('198.51.100.1'))->assertOk();
        // It counts for this admin only, and guessing from there stays slow.
        for ($i = 0; $i < 5; $i++) {
            $this->assertCode('credentials_wrong', $this->signIn('mo@example.com', 'wrong password', $this->visitor('198.51.100.1')));
        }
        $this->signIn('mo@example.com', headers: $this->visitor('198.51.100.1'))->assertStatus(429);
    }

    public function test_browsers_of_other_sites_get_nothing(): void
    {
        $admin = $this->admin();
        $from = ['Origin' => 'https://evil.example'];
        foreach ([$this->admins($admin, 'GET', '/me', headers: $from), $this->admins(null, 'GET', '/me', headers: $from), $this->admins(null, 'GET', '/nothing', headers: $from),
            $this->call('OPTIONS', '/api/admin/v1/me', server: ['HTTP_ORIGIN' => 'https://evil.example', 'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'GET'])] as $answer) {
            $this->assertSame([], array_filter(array_keys($answer->headers->all()), fn (string $name): bool => str_starts_with($name, 'access-control')));
        }
        // The app's own API is as it was.
        $this->getJson('/api/v1/auth/methods', $from)->assertHeader('Access-Control-Allow-Origin', '*');
        $me = $this->admins($admin, 'GET', '/me')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString('no-store', (string) $me->headers->get('Cache-Control'));
        $this->assertStringContainsString('no-store', (string) $this->admins(null, 'GET', '/me')->headers->get('Cache-Control'));
    }
}
