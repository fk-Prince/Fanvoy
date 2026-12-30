<?php

declare(strict_types=1);

namespace Tests\Feature\Foundation;

use App\Http\Middleware\TrustedProxies;
use App\Models\Admin;
use App\Models\User;
use App\Providers\AppServiceProvider;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\URL;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class TrustedProxiesTest extends TestCase
{
    private const string PROXY = '10.0.0.2';

    private const string SITE_KEY = 'only-for-tests-only-for-tests-only-for-tests';

    private function signIn(string $from, array $headers = []): TestResponse
    {
        return $this->withServerVariables(['REMOTE_ADDR' => $from])->postJson('/api/v1/auth/sign-in', [], $headers);
    }

    /** As a phone asks for its own profile through the proxy, which ends the https connection. */
    private function photoAddress(User $user, array $headers = []): string
    {
        $token = $user->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();

        return $this->withServerVariables(['REMOTE_ADDR' => self::PROXY])
            ->get('http://api.fanvoy.app/api/v1/profile', ['X-Forwarded-Proto' => 'https', 'Authorization' => "Bearer {$token}", ...$headers])->assertOk()->json('photoUri');
    }

    private function openPhoto(string $address): TestResponse
    {
        // The proxy speaks http to this server and says that the visitor did not.
        return $this->withServerVariables(['REMOTE_ADDR' => self::PROXY])->get(str_replace('https://', 'http://', $address), ['X-Forwarded-Proto' => 'https', 'X-Forwarded-For' => '203.0.113.9']);
    }

    private function personWithPhoto(): User
    {
        $user = User::factory()->create();
        $this->api($user, 'POST', '/profile/photo', ['photo' => UploadedFile::fake()->image('me.jpg', 60, 60)])->assertOk();

        return $user->refresh();
    }

    public function test_nobody_is_trusted_by_default(): void
    {
        $this->assertSame([], config('fanvoy.trusted_proxies'));
        config(['fanvoy.sign_in.requests_per_minute' => 2]);
        foreach ([1, 2] as $i) {
            $this->assertNotSame(429, $this->signIn('198.51.100.1', ['X-Forwarded-For' => "203.0.113.{$i}"])->status());
        }
        // Another made-up address is no way around the limit.
        $this->signIn('198.51.100.1', ['X-Forwarded-For' => '203.0.113.3'])->assertStatus(429);
    }

    public function test_behind_a_trusted_proxy_every_visitor_has_a_limit_of_their_own(): void
    {
        config(['fanvoy.sign_in.requests_per_minute' => 2, 'fanvoy.trusted_proxies' => [self::PROXY]]);
        foreach ([1, 2] as $i) {
            // What the visitor sent along stands first; the proxy adds the real one at the end.
            $this->signIn(self::PROXY, ['X-Forwarded-For' => "192.0.2.{$i}, 203.0.113.1"]);
        }
        $this->signIn(self::PROXY, ['X-Forwarded-For' => '192.0.2.3, 203.0.113.1'])->assertStatus(429);
        $this->assertNotSame(429, $this->signIn(self::PROXY, ['X-Forwarded-For' => '203.0.113.2'])->status());
        // Someone who gets past the proxy counts by the address of the connection.
        foreach ([1, 2] as $i) {
            $this->signIn('198.51.100.1', ['X-Forwarded-For' => "203.0.113.5{$i}"]);
        }
        $this->signIn('198.51.100.1', ['X-Forwarded-For' => '203.0.113.60'])->assertStatus(429);
    }

    public function test_photo_links_work_behind_a_trusted_proxy_only(): void
    {
        $user = $this->personWithPhoto();
        config(['fanvoy.trusted_proxies' => [self::PROXY]]);
        $address = $this->photoAddress($user, ['X-Forwarded-Host' => 'evil.example', 'X-Forwarded-Port' => '8443', 'X-Forwarded-Prefix' => '/evil']);
        $this->assertStringStartsWith('https://api.fanvoy.app/api/v1/photos/', $address);
        $this->openPhoto($address)->assertOk();
        $this->assertCode('not_found', $this->openPhoto($address.'0'));
        // Why the setting matters: the server then believes that the visitor used http, and the signature is for https.
        config(['fanvoy.trusted_proxies' => []]);
        $this->assertCode('not_found', $this->openPhoto($address));
    }

    public function test_a_real_server_makes_links_for_its_own_address(): void
    {
        $user = $this->personWithPhoto();
        config(['fanvoy.trusted_proxies' => [self::PROXY], 'app.url' => 'https://api.fanvoy.app']);
        $this->app->detectEnvironment(fn (): string => 'production');
        try {
            (new AppServiceProvider($this->app))->boot();
            $token = $user->createToken('test')->plainTextToken;
            $this->app['auth']->forgetGuards();
            $address = $this->withServerVariables(['REMOTE_ADDR' => self::PROXY])
                ->get('http://evil.example/api/v1/profile', ['X-Forwarded-Proto' => 'https', 'Authorization' => "Bearer {$token}"])->assertOk()->json('photoUri');
            $this->assertStringStartsWith('https://api.fanvoy.app/api/v1/photos/', $address);
            $this->openPhoto($address)->assertOk();
        } finally {
            URL::forceRootUrl(null);
            URL::forceScheme(null);
            $this->app->detectEnvironment(fn (): string => 'testing');
            (new AppServiceProvider($this->app))->boot();
        }
    }

    public function test_everyone_a_name_and_wide_ranges_are_refused(): void
    {
        $good = ['127.0.0.1', '10.0.0.0/8', '173.245.48.0/20', '::1', '2400:cb00::/32'];
        $bad = ['*', '**', 'REMOTE_ADDR', 'PRIVATE_SUBNETS', 'proxy.example', '0.0.0.0/0', '::/0', '10.0.0.0/7', '2000::/3', '10.0.0.0/33', '10.0.0.0/', '10.0.0.0/8/8', '10.0.0.0/-1'];
        config(['fanvoy.trusted_proxies' => [...$bad, ...$good]]);
        $this->assertSame($good, TrustedProxies::accepted());
        $this->assertSame($bad, TrustedProxies::refused());

        config(['fanvoy.sign_in.requests_per_minute' => 2, 'fanvoy.trusted_proxies' => ['*', '0.0.0.0/0']]);
        foreach ([1, 2] as $i) {
            $this->signIn('198.51.100.1', ['X-Forwarded-For' => "203.0.113.{$i}"]);
        }
        $this->signIn('198.51.100.1', ['X-Forwarded-For' => '203.0.113.3'])->assertStatus(429);
    }

    public function test_the_admin_website_still_says_who_its_visitor_is(): void
    {
        config(['fanvoy.trusted_proxies' => ['10.0.0.0/8'], 'fanvoy.admin.site_key' => self::SITE_KEY]);
        Admin::query()->create(['name' => 'Mo Derator', 'email' => 'mo@example.com', 'password' => 'a long test password', 'role' => 'owner']);
        // The proxy in front of this server only sees the website, at 198.51.100.7. The last visitor is in a trusted range.
        $guess = fn (string $visitor, string $key = self::SITE_KEY) => $this->withServerVariables(['REMOTE_ADDR' => self::PROXY])->postJson(
            '/api/admin/v1/sign-in', ['email' => 'mo@example.com', 'password' => 'wrong password'],
            ['X-Forwarded-For' => '198.51.100.7', 'X-Fanvoy-Site-Key' => $key, 'X-Fanvoy-Visitor' => $visitor],
        );
        foreach (['203.0.113.7', '10.1.1.1'] as $visitor) {
            for ($i = 0; $i < 5; $i++) {
                $guess($visitor)->assertStatus(422);
            }
            $guess($visitor)->assertStatus(429);
        }
        $guess('203.0.113.8')->assertStatus(422);
        // Without the right key nobody is believed, and all count as the website's own address.
        for ($i = 0; $i < 5; $i++) {
            $guess("203.0.113.2{$i}", 'wrong')->assertStatus(422);
        }
        $guess('203.0.113.30', 'wrong')->assertStatus(429);
    }
}
