<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\Passwords;
use App\Domain\Accounts\SignInCodeMail;
use App\Models\User;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;
use OpenSSLAsymmetricKey;
use Tests\TestCase;

/** With made-up keys. Neither Google nor Apple is ever called. */
class ProviderSignInTest extends TestCase
{
    /** @var array<string, OpenSSLAsymmetricKey> */
    private static array $keys = [];

    /** @var array<string> ids of the keys the provider publishes */
    private array $published = ['one'];

    protected function setUp(): void
    {
        parent::setUp();
        config(['fanvoy.sign_in.google_client_ids' => ['our-app', 'our-ios-app'], 'fanvoy.sign_in.apple_client_ids' => ['com.fanvoy']]);
        Http::fake([
            'www.googleapis.com/oauth2/v3/certs' => fn () => Http::response(['keys' => array_map(self::jwk(...), $this->published)]),
            'appleid.apple.com/auth/keys' => fn () => Http::response(['keys' => array_map(self::jwk(...), $this->published)]),
        ]);
    }

    private static function key(string $id): OpenSSLAsymmetricKey
    {
        if (! isset(self::$keys[$id])) {
            // PHP on Windows needs to be told where a configuration is.
            $config = tempnam(sys_get_temp_dir(), 'ssl');
            file_put_contents($config, "[req]\ndistinguished_name=dn\n[dn]\n");
            $bits = $id === 'small' ? 1024 : 2048;
            self::$keys[$id] = openssl_pkey_new(['private_key_bits' => $bits, 'private_key_type' => OPENSSL_KEYTYPE_RSA, 'config' => $config]);
            unlink($config);
        }

        return self::$keys[$id];
    }

    private static function encode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    /** @return array<string, string> */
    private static function jwk(string $id): array
    {
        $rsa = openssl_pkey_get_details(self::key($id))['rsa'];

        return ['kty' => 'RSA', 'kid' => $id, 'use' => 'sig', 'alg' => 'RS256', 'n' => self::encode($rsa['n']), 'e' => self::encode($rsa['e'])];
    }

    private function token(array $claims = [], array $header = [], string $signedWith = 'one'): string
    {
        $claims = [
            'iss' => 'https://accounts.google.com', 'aud' => 'our-app', 'sub' => 'g-1', 'iat' => now()->getTimestamp(),
            'exp' => now()->addHour()->getTimestamp(), 'email' => 'Fan@Example.com', 'email_verified' => true, 'hd' => 'example.com', ...$claims,
        ];
        $body = self::encode(json_encode(['alg' => 'RS256', 'kid' => $signedWith, ...$header])).'.'.self::encode(json_encode($claims));
        openssl_sign($body, $signature, self::key($signedWith), OPENSSL_ALGO_SHA256);

        return $body.'.'.self::encode($signature);
    }

    private function signIn(string $token, string $method = 'google'): TestResponse
    {
        return $this->withServerVariables(['REMOTE_ADDR' => '10.'.random_int(0, 255).'.'.random_int(0, 255).'.1'])
            ->api(null, 'POST', '/auth/sign-in', ['method' => $method, 'idToken' => $token, 'deviceName' => 'iPhone']);
    }

    public function test_a_good_token_signs_in_and_the_same_person_comes_back(): void
    {
        $first = $this->signIn($this->token())->assertOk();
        $user = User::query()->sole();
        $this->assertSame(['userId' => $user->id, 'method' => 'google', 'hasProfile' => false], $first->json('session'));
        $this->assertSame(['fan@example.com', 'g-1'], [$user->email, $user->google_id]);
        $this->withToken($first->json('token'))->getJson('/api/v1/auth/session')->assertJsonPath('method', 'google');
        // Known by their id at Google, also when the address there changes.
        $this->assertSame($user->id, $this->signIn($this->token(['email' => 'new@example.com', 'aud' => 'our-ios-app']))->json('session.userId'));
        Http::assertSentCount(1);
    }

    public function test_apple_and_its_text_booleans(): void
    {
        $claims = ['iss' => 'https://appleid.apple.com', 'aud' => 'com.fanvoy', 'sub' => 'a-1', 'email_verified' => 'true', 'email' => 'Fan@iCloud.com'];
        $this->signIn($this->token($claims), 'apple')->assertOk()->assertJsonPath('session.method', 'apple');
        $this->assertSame('fan@icloud.com', User::query()->sole()->email);
        // One provider's token is not good for the other.
        $this->assertCode('invalid', $this->signIn($this->token($claims)));
        $this->assertCode('invalid', $this->signIn($this->token(), 'apple'));
    }

    public function test_an_existing_account_is_linked_only_by_a_verified_address(): void
    {
        $mine = User::factory()->create(['email' => 'fan@example.com']);
        $stranger = $this->signIn($this->token(['sub' => 'g-2', 'email_verified' => false]))->assertOk()->json('session.userId');
        $this->assertNotSame($mine->id, $stranger);
        $this->assertNull(User::query()->find($stranger)->email);

        $this->signIn($this->token())->assertJsonPath('session.userId', $mine->id)->assertJsonPath('session.hasProfile', true);
        // The address now belongs to someone else at Google: they do not get this account.
        $this->assertNotSame($mine->id, $this->signIn($this->token(['sub' => 'g-3']))->json('session.userId'));
        $this->assertSame('g-1', $mine->refresh()->google_id);
    }

    public function test_google_cannot_vouch_for_an_address_it_does_not_host(): void
    {
        Mail::fake();
        $mine = User::factory()->create(['email' => 'fan@example.com']);
        $token = $this->token(['hd' => null]);
        $stranger = $this->token(['hd' => null, 'sub' => 'g-9', 'email' => 'nobody@example.com']);
        // The same with and without an account, so it does not tell which.
        foreach ([$token, $stranger, $this->token(['hd' => '']), $this->token(['hd' => null, 'email' => 'fan@example.com.gmail.com.example'])] as $unsure) {
            $this->assertCode('email_code_required', $this->signIn($unsure)->assertStatus(409));
        }
        $this->assertDatabaseCount('users', 1);
        $this->assertNull($mine->refresh()->google_id);

        $challenge = $this->api(null, 'POST', '/auth/email-code', ['email' => 'fan@example.com'])->json('challenge');
        $code = Mail::sent(SignInCodeMail::class)->sole()->code;
        $with = fn (array $proof): TestResponse => $this->api(null, 'POST', '/auth/sign-in', ['method' => 'google', 'idToken' => $token, 'deviceName' => 'x', ...$proof]);
        $this->assertCode('invalid', $with(['code' => $code]));
        $this->assertCode('code_wrong', $with(['challenge' => $challenge, 'code' => $code === '000000' ? '000001' : '000000']));
        $with(['challenge' => $challenge, 'code' => $code])->assertOk()->assertJsonPath('session.userId', $mine->id)->assertJsonPath('session.method', 'google');
        $this->assertSame('g-1', $mine->refresh()->google_id);
        // From now on the id at Google is enough.
        $this->signIn($token)->assertOk()->assertJsonPath('session.userId', $mine->id);
    }

    public function test_linking_neither_opens_an_account_with_a_password_nor_takes_the_password_away(): void
    {
        $mine = User::factory()->create(['email' => 'fan@example.com', 'password' => Passwords::hash('violet kettle 42')]);
        $withPassword = fn (): TestResponse => $this->api(null, 'POST', '/auth/sign-in', ['method' => 'password', 'email' => 'fan@example.com', 'password' => 'violet kettle 42']);
        // Someone made a Google account that only says it has this address.
        $this->assertCode('email_code_required', $this->signIn($this->token(['hd' => null, 'sub' => 'g-evil'])));
        $this->signIn($this->token(['email_verified' => false, 'sub' => 'g-evil']))->assertOk();
        $this->assertNull($mine->refresh()->google_id);
        $withPassword()->assertOk()->assertJsonPath('session.userId', $mine->id);

        $here = $this->signIn($this->token())->assertOk()->assertJsonPath('session.userId', $mine->id)->json('token');
        $this->app['auth']->forgetGuards();
        $this->withToken($here)->getJson('/api/v1/auth/session')->assertJsonPath('method', 'google')->assertJsonPath('hasPassword', true);
        $withPassword()->assertOk()->assertJsonPath('session.userId', $mine->id);
        // Signed in with Google, the password still needs the old one.
        $this->app['auth']->forgetGuards();
        $this->assertCode('invalid', $this->withToken($here)->putJson('/api/v1/auth/password', ['newPassword' => 'quiet lantern 77']));
    }

    public function test_apple_only_vouches_for_its_own_addresses(): void
    {
        $mine = User::factory()->create(['email' => 'office@company.example']);
        $claims = fn (string $email): array => ['iss' => 'https://appleid.apple.com', 'aud' => 'com.fanvoy', 'sub' => 'a-'.$email, 'email' => $email];
        foreach (['office@company.example', 'nobody@company.example', 'x@icloud.com.example', 'x@noticloud.com', 'x@gmail.com'] as $email) {
            $this->assertCode('email_code_required', $this->signIn($this->token($claims($email)), 'apple')->assertStatus(409));
        }
        $this->assertNull($mine->refresh()->apple_id);
        foreach (['a@icloud.com', 'a@me.com', 'a@mac.com', 'a@privaterelay.appleid.com'] as $email) {
            $this->signIn($this->token($claims($email)), 'apple')->assertOk();
        }
        // Google does not host these, and Apple does not host Gmail.
        $this->assertCode('email_code_required', $this->signIn($this->token(['hd' => null, 'sub' => 'g-7', 'email' => 'a@icloud.com'])));
    }

    public function test_google_vouches_for_gmail(): void
    {
        $mine = User::factory()->create(['email' => 'fan@gmail.com']);
        $this->signIn($this->token(['hd' => null, 'email' => 'Fan@gmail.com']))->assertOk()->assertJsonPath('session.userId', $mine->id);
    }

    public function test_tokens_that_are_not_for_us_or_not_real(): void
    {
        $good = $this->token();
        [$head, $body, $signature] = explode('.', $good);
        $forged = self::encode(json_encode(['iss' => 'https://accounts.google.com', 'aud' => 'our-app', 'sub' => 'victim', 'iat' => 1, 'exp' => 9999999999]));
        $bad = [
            'someone else\'s app' => $this->token(['aud' => 'other-app']),
            'list of audiences' => $this->token(['aud' => ['our-app']]),
            'other issuer' => $this->token(['iss' => 'https://accounts.google.com.evil.example']),
            'run out' => $this->token(['exp' => now()->subMinutes(2)->getTimestamp()]),
            'no end' => $this->token(['exp' => null]),
            'from the future' => $this->token(['iat' => now()->addMinutes(5)->getTimestamp()]),
            'no subject' => $this->token(['sub' => '']),
            'number as subject' => $this->token(['sub' => 5]),
            'changed content' => "{$head}.{$forged}.{$signature}",
            'no signature' => "{$head}.{$body}.",
            'algorithm none' => self::encode(json_encode(['alg' => 'none', 'kid' => 'one'])).".{$body}.",
            'algorithm HS256' => $this->token([], ['alg' => 'HS256']),
            'unknown key' => $this->token([], [], 'two'),
            'other key under a known name' => $this->token([], ['kid' => 'one'], 'two'),
            'no key name' => $this->token([], ['kid' => null]),
            'not a token' => 'hello',
        ];
        foreach ($bad as $why => $token) {
            $answer = $this->signIn($token);
            $this->assertSame('invalid', $answer->json('error.code'), $why);
        }
        $this->assertCode('invalid', $this->signIn(''));
        $this->assertCode('invalid', $this->signIn(str_repeat('a', 9000)));
        $this->assertDatabaseCount('users', 0);
        $this->signIn($good)->assertOk();
    }

    public function test_a_key_that_is_too_small_is_refused(): void
    {
        $this->published = ['small'];
        $this->assertCode('invalid', $this->signIn($this->token([], [], 'small')));
    }

    public function test_new_keys_are_fetched_but_not_for_every_made_up_name(): void
    {
        $this->signIn($this->token())->assertOk();
        for ($i = 0; $i < 3; $i++) {
            $this->assertCode('invalid', $this->signIn($this->token([], ['kid' => "made-up-{$i}"])));
        }
        Http::assertSentCount(1);
        $this->published = ['two'];
        $this->travel(61)->seconds();
        $this->signIn($this->token([], [], 'two'))->assertOk();
        Http::assertSentCount(2);
        Http::assertSent(fn (Request $r): bool => $r->method() === 'GET' && $r->body() === '');
    }

    public function test_a_suspended_person_cannot_come_back_this_way(): void
    {
        User::factory()->create(['email' => 'fan@example.com', 'suspended_at' => now()]);
        config(['fanvoy.safety.suspension_key' => str_repeat('k', 32), 'fanvoy.account_deletion' => true]);
        $token = $this->signIn($this->token())->assertStatus(403)->assertJsonPath('error.code', 'account_suspended')->json('error.deletionToken');
        $this->withToken($token)->deleteJson('/api/v1/auth/account')->assertNoContent();

        // Not with the same id, not with the same address under another id, and not as a link to another account.
        $this->assertCode('account_suspended', $this->signIn($this->token(['email' => 'new@example.com'])));
        $this->assertCode('account_suspended', $this->signIn($this->token(['sub' => 'g-2'])));
        $other = User::factory()->create(['email' => 'new@example.com']);
        $this->assertCode('account_suspended', $this->signIn($this->token(['email' => 'new@example.com'])));
        $this->assertNull($other->refresh()->google_id);
        $this->assertDatabaseCount('users', 1);
        // An address nobody verified proves nothing about who this is.
        $this->signIn($this->token(['sub' => 'g-2', 'email_verified' => false]))->assertOk();
    }
}
