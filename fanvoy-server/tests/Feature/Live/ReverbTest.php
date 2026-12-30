<?php

declare(strict_types=1);

namespace Tests\Feature\Live;

use App\Models\Message;
use App\Models\User;
use App\Support\Changes;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;
use Symfony\Component\Process\Process;
use Tests\TestCase;
use Throwable;

/** With a real Reverb server on port 8091. Takes the port, so only on request: `REVERB_TEST=1`. */
class ReverbTest extends TestCase
{
    private const int PORT = 8091;

    private ?Process $server = null;

    protected function setUp(): void
    {
        parent::setUp();
        if (getenv('REVERB_TEST') !== '1') {
            $this->markTestSkipped('Set REVERB_TEST=1 to run this with a real live server.');
        }
        $this->assertFalse($this->listening(), 'Port 8091 is in use.');
        $env = ['REVERB_APP_ID' => 'test', 'REVERB_APP_KEY' => 'test-key', 'REVERB_APP_SECRET' => 'test-secret', 'REVERB_HOST' => '127.0.0.1',
            'REVERB_PORT' => (string) self::PORT, 'REVERB_APP_MAX_CONNECTIONS' => '5', 'REVERB_SCHEME' => 'http', 'CACHE_STORE' => 'array', 'DB_DATABASE' => DB::connection()->getDatabaseName()];
        $this->server = new Process([PHP_BINARY, 'artisan', 'reverb:start', '--host=127.0.0.1', '--port='.self::PORT], base_path(), $env, null, null);
        $this->server->start();
        for ($i = 0; $i < 100 && ! $this->listening(); $i++) {
            usleep(100_000);
        }
        $this->assertTrue($this->listening(), $this->server->getOutput().$this->server->getErrorOutput());

        config(['broadcasting.default' => 'reverb', 'broadcasting.connections.reverb' => [
            ...config('broadcasting.connections.reverb'), 'key' => 'test-key', 'secret' => 'test-secret', 'app_id' => 'test',
            'options' => ['host' => '127.0.0.1', 'port' => self::PORT, 'scheme' => 'http', 'useTLS' => false, 'timeout' => 1],
        ]]);
        // The channels were registered for the connection that tests use normally.
        require base_path('routes/channels.php');
    }

    protected function tearDown(): void
    {
        $this->server?->stop(1);
        parent::tearDown();
    }

    private function listening(): bool
    {
        $try = @stream_socket_client('tcp://127.0.0.1:'.self::PORT, $code, $message, 0.3);

        return $try !== false && fclose($try);
    }

    private function listen(User $user): Socket
    {
        $socket = new Socket(self::PORT, 'test-key');
        $channel = "private-user.{$user->id}";
        $auth = $this->api($user, 'POST', '/broadcasting/auth', ['socket_id' => $socket->id, 'channel_name' => $channel])->assertOk()->json('auth');
        $socket->send(['event' => 'pusher:subscribe', 'data' => ['channel' => $channel, 'auth' => $auth]]);
        $this->assertSame('pusher_internal:subscription_succeeded', $socket->receive()['event'] ?? null);

        return $socket;
    }

    public function test_a_message_reaches_the_members_as_a_hint_without_content(): void
    {
        [$ana, $me, $eli] = User::factory()->count(3)->create()->all();
        $group = $this->group($this->concert(), $ana, [$me]);
        [$anaPhone, $myPhone, $eliPhone] = [$this->listen($ana), $this->listen($me), $this->listen($eli)];
        $times = [];
        for ($i = 0; $i < 10; $i++) {
            $start = microtime(true);
            $this->api($me, 'POST', "/groups/{$group->id}/messages", ['clientId' => (string) Str::uuid(), 'text' => 'A secret place'])->assertOk();
            foreach ([[$anaPhone, $ana], [$myPhone, $me]] as [$phone, $user]) {
                $got = $phone->receive();
                $this->assertSame(['event' => 'changed', 'data' => '{"topics":["chat"]}', 'channel' => "private-user.{$user->id}"], $got);
            }
            $times[] = (microtime(true) - $start) * 1000;
        }
        $this->assertNull($eliPhone->receive(0.5));
        $this->assertSame(10, Message::query()->count());
        sort($times);
        fwrite(STDERR, sprintf("\nFrom the request to both phones: median %.0f ms, slowest %.0f ms\n", $times[5], $times[9]));
    }

    public function test_nobody_can_listen_to_someone_else(): void
    {
        [$ana, $me] = User::factory()->count(2)->create()->all();
        $socket = new Socket(self::PORT, 'test-key');
        $theirs = "private-user.{$ana->id}";
        $this->assertCode('not_allowed', $this->api($me, 'POST', '/broadcasting/auth', ['socket_id' => $socket->id, 'channel_name' => $theirs]));
        $mine = $this->api($me, 'POST', '/broadcasting/auth', ['socket_id' => $socket->id, 'channel_name' => "private-user.{$me->id}"])->json('auth');
        // Without a signature, with a made-up one, and with the one for your own channel.
        foreach ([null, 'test-key:made-up', $mine] as $auth) {
            $socket->send(['event' => 'pusher:subscribe', 'data' => ['channel' => $theirs, 'auth' => $auth]]);
            $this->assertSame('pusher:error', $socket->receive()['event'] ?? null);
        }
        Changes::notify([$ana->id], ['chat']);
        $this->assertNull($socket->receive(0.5));
    }

    public function test_phones_cannot_send_anything_to_each_other(): void
    {
        $me = User::factory()->create();
        [$one, $two] = [$this->listen($me), $this->listen($me)];
        $one->send(['event' => 'client-hello', 'channel' => "private-user.{$me->id}", 'data' => ['a' => 1]]);
        $this->assertSame('pusher:error', $one->receive()['event'] ?? null);
        $this->assertNull($two->receive(0.5));
    }

    public function test_a_phone_that_sends_too_much_is_cut_off(): void
    {
        $socket = new Socket(self::PORT, 'test-key');
        for ($i = 0; $i < 60; $i++) {
            $socket->send(['event' => 'pusher:ping']);
            $this->assertSame('pusher:pong', $socket->receive()['event'] ?? null);
        }
        $socket->send(['event' => 'pusher:ping']);
        try {
            $answer = $socket->receive()['event'] ?? null;
        } catch (RuntimeException) {
            $answer = null;
        }
        $this->assertNotSame('pusher:pong', $answer);
        $this->assertSame('pusher:pong', $this->pinged());
    }

    private function pinged(): ?string
    {
        $other = new Socket(self::PORT, 'test-key');
        $other->send(['event' => 'pusher:ping']);

        return $other->receive()['event'] ?? null;
    }

    public function test_there_is_a_limit_to_the_number_of_connections(): void
    {
        $open = array_map(fn (): Socket => new Socket(self::PORT, 'test-key'), range(1, 5));
        $refused = false;
        try {
            $open[] = new Socket(self::PORT, 'test-key');
        } catch (Throwable) {
            $refused = true;
        }
        $this->assertTrue($refused);
    }
}
