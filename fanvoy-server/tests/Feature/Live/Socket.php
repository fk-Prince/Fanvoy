<?php

declare(strict_types=1);

namespace Tests\Feature\Live;

use RuntimeException;

/** Just enough of a WebSocket client to listen to Reverb like a phone does. */
final class Socket
{
    /** @var resource */
    private $stream;

    public readonly string $id;

    public function __construct(int $port, string $key)
    {
        $stream = stream_socket_client("tcp://127.0.0.1:{$port}", $code, $message, 5);
        if ($stream === false) {
            throw new RuntimeException("No connection: {$message}");
        }
        $this->stream = $stream;
        stream_set_timeout($stream, 5);
        fwrite($stream, "GET /app/{$key}?protocol=7 HTTP/1.1\r\nHost: 127.0.0.1:{$port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
            .'Sec-WebSocket-Key: '.base64_encode(random_bytes(16))."\r\nSec-WebSocket-Version: 13\r\n\r\n");
        $status = (string) fgets($stream);
        while (! in_array(fgets($stream), ["\r\n", false], true)) {
        }
        if (! str_contains($status, ' 101 ')) {
            throw new RuntimeException("Refused: {$status}");
        }
        $this->id = json_decode($this->receive()['data'] ?? '{}', true)['socket_id'];
    }

    /** @param  array<string, mixed>  $message */
    public function send(array $message): void
    {
        $text = json_encode($message, JSON_THROW_ON_ERROR);
        $mask = random_bytes(4);
        $size = strlen($text);
        fwrite($this->stream, "\x81".($size < 126 ? chr(0x80 | $size) : "\xFE".pack('n', $size)).$mask.($text ^ str_repeat($mask, intdiv($size, 4) + 1)));
    }

    /** @return ?array<string, mixed> null when nothing comes within that time */
    public function receive(float $seconds = 5): ?array
    {
        $read = [$this->stream];
        $none = null;
        if (stream_select($read, $none, $none, (int) $seconds, (int) (fmod($seconds, 1) * 1e6)) !== 1) {
            return null;
        }
        $size = ord($this->read(2)[1]) & 0x7F;
        if ($size === 126) {
            $size = unpack('n', $this->read(2))[1];
        }

        return json_decode($this->read($size), true);
    }

    public function close(): void
    {
        fclose($this->stream);
    }

    private function read(int $bytes): string
    {
        $data = $bytes === 0 ? '' : stream_get_contents($this->stream, $bytes);
        if ($data === false || strlen($data) < $bytes) {
            throw new RuntimeException('The connection ended');
        }

        return $data;
    }
}
