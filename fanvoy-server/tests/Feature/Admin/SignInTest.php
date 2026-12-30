<?php

declare(strict_types=1);

namespace Tests\Feature\Admin;

use App\Models\Admin;
use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class SignInTest extends AdminTestCase
{
    private function try(string $email, string $password)
    {
        return $this->post('/admin/sign-in', ['email' => $email, 'password' => $password]);
    }

    public function test_every_page_needs_a_moderator(): void
    {
        $user = User::factory()->create();
        $concert = $this->concert();
        $this->report($user, 'user', $user->id);
        $pages = ['/', '/reports', "/reports/user/{$user->id}", "/reports/user/{$user->id}/close", '/concerts', "/concerts/{$concert->id}",
            "/concerts/{$concert->id}/cancel", '/suspended', "/suspended/{$user->id}/lift", '/log'];
        $token = $user->createToken('app')->plainTextToken;
        foreach ($pages as $page) {
            $this->get("/admin{$page}")->assertRedirect('/admin/sign-in');
            // An app account is not a way in.
            $this->withToken($token)->get("/admin{$page}")->assertRedirect('/admin/sign-in');
        }
        foreach (["/reports/user/{$user->id}/suspend", "/concerts/{$concert->id}/cancel", "/suspended/{$user->id}/lift", '/sign-out'] as $action) {
            $this->post("/admin{$action}", ['note' => 'Let me in'])->assertRedirect('/admin/sign-in');
        }
        $this->assertNull($user->refresh()->suspended_at);
        $this->assertSame('scheduled', $concert->refresh()->status);
    }

    public function test_signing_in_and_out(): void
    {
        $this->moderator();
        $this->get('/admin/log')->assertRedirect('/admin/sign-in');
        $before = session()->getId();
        $this->try('MOD@example.com', self::PASSWORD)->assertRedirect('/admin/log');
        $this->assertNotSame($before, session()->getId());
        $this->assertAuthenticated('admin');
        $this->get('/admin/sign-in')->assertRedirect('/admin/reports');
        $this->post('/admin/sign-out')->assertRedirect('/admin/sign-in');
        $this->assertGuest('admin');
    }

    public function test_a_wrong_password_and_an_unknown_address_look_the_same(): void
    {
        $this->moderator();
        $this->try('mod@example.com', 'wrong password')->assertSessionHasErrors(['email' => __('admin.sign_in.wrong')]);
        $this->try('nobody@example.com', 'wrong password')->assertSessionHasErrors(['email' => __('admin.sign_in.wrong')]);
        $this->assertGuest('admin');
    }

    public function test_five_tries_a_minute(): void
    {
        $this->moderator();
        foreach (range(1, 5) as $_) {
            $this->try('mod@example.com', 'wrong password');
        }
        $this->try('mod@example.com', self::PASSWORD)->assertSessionHasErrors(['email' => __('admin.sign_in.throttled')]);
        $this->assertGuest('admin');
        $this->travel(61)->seconds();
        $this->try('mod@example.com', self::PASSWORD)->assertRedirect('/admin/reports');
    }

    public function test_strangers_everywhere_are_slowed_down_but_do_not_lock_the_moderator_out(): void
    {
        $this->moderator();
        $from = fn (string $ip) => $this->withServerVariables(['REMOTE_ADDR' => $ip]);
        $from('10.8.0.1');
        $cookie = $this->try('mod@example.com', self::PASSWORD)->assertRedirect('/admin/reports')->getCookie('moderator_browser');
        $this->assertTrue($cookie->isHttpOnly());
        $this->post('/admin/sign-out');

        // One guess from each network, so no limit per network notices.
        for ($i = 0; $i < 19; $i++) {
            $from("10.8.1.{$i}")->try('mod@example.com', 'wrong password')->assertSessionHasErrors(['email' => __('admin.sign_in.wrong')]);
        }
        $from('10.8.2.1')->try('mod@example.com', self::PASSWORD)->assertSessionHasErrors(['email' => __('admin.sign_in.throttled')]);
        $from('10.8.2.2')->withCookie('moderator_browser', 'made up')->try('mod@example.com', self::PASSWORD)->assertSessionHasErrors(['email' => __('admin.sign_in.throttled')]);
        $this->assertGuest('admin');
        // Another account is not affected, and the moderator's own browser is let in.
        $from('10.8.2.3')->try('other@example.com', 'wrong password')->assertSessionHasErrors(['email' => __('admin.sign_in.wrong')]);
        $from('10.8.2.4')->withCookie('moderator_browser', $cookie->getValue())->try('mod@example.com', self::PASSWORD)->assertRedirect('/admin/reports');
        $this->post('/admin/sign-out');
        // Anywhere else it takes ten minutes at most.
        $this->travel(601)->seconds();
        $from('10.8.2.5')->withCookie('moderator_browser', '')->try('mod@example.com', self::PASSWORD)->assertRedirect('/admin/reports');
    }

    public function test_the_headers_allow_no_script_no_frame_and_no_copy(): void
    {
        foreach ([$this->get('/admin/sign-in'), $this->get('/admin/reports'), $this->open('/reports'), $this->open('/reports/user/nobody')] as $response) {
            $policy = (string) $response->headers->get('Content-Security-Policy');
            $this->assertStringContainsString("default-src 'none'", $policy);
            $this->assertStringContainsString("frame-ancestors 'none'", $policy);
            $this->assertStringNotContainsString('unsafe', $policy);
            $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        }
    }

    public function test_a_form_without_its_token_is_refused(): void
    {
        $this->moderator();
        // The framework skips this check while testing, so ask it directly.
        $this->app['env'] = 'production';
        $this->try('mod@example.com', self::PASSWORD)->assertStatus(419);
        $this->assertGuest('admin');
    }

    public function test_the_command_creates_a_moderator(): void
    {
        $ask = __('admin.command.password', ['length' => 12]);
        $this->artisan('fanvoy:admin', ['email' => 'New@Example.com', 'name' => 'Nia'])
            ->expectsQuestion($ask, self::PASSWORD)->expectsQuestion(__('admin.command.repeat'), self::PASSWORD)
            ->doesntExpectOutputToContain(self::PASSWORD)->assertSuccessful();
        $admin = Admin::query()->sole();
        $this->assertSame(['new@example.com', 'Nia'], [$admin->email, $admin->name]);
        $this->assertTrue(Hash::check(self::PASSWORD, $admin->password));

        $this->artisan('fanvoy:admin', ['email' => 'new@example.com', 'name' => 'Nia'])->assertFailed();
        $this->artisan('fanvoy:admin', ['email' => 'nonsense', 'name' => 'Nia'])->assertFailed();
        foreach (['short', Str::repeat('x', 73), 'passwordpassword', 'b@example.com'] as $bad) {
            $this->artisan('fanvoy:admin', ['email' => 'b@example.com', 'name' => 'B'])->expectsQuestion($ask, $bad)->assertFailed();
        }
        $this->artisan('fanvoy:admin', ['email' => 'b@example.com', 'name' => 'B'])
            ->expectsQuestion($ask, self::PASSWORD)->expectsQuestion(__('admin.command.repeat'), 'something else')->assertFailed();
        $this->assertSame(1, Admin::query()->count());
    }

    public function test_an_unknown_address_takes_the_same_work_as_a_wrong_password(): void
    {
        $this->moderator();
        $this->moderator('gone@example.com')->update(['deactivated_at' => now()]);
        // Both are equally slow, so the time of the answer does not tell who is a moderator.
        Hash::shouldReceive('check')->once()->andReturnFalse();
        Hash::shouldReceive('make')->twice()->andReturn('');
        foreach (['mod@example.com', 'nobody@example.com', 'gone@example.com'] as $email) {
            $this->try($email, 'wrong password')->assertSessionHasErrors(['email' => __('admin.sign_in.wrong')]);
        }
    }
}
