<?php

declare(strict_types=1);

namespace Tests\Feature\Storage;

use App\Domain\Accounts\Cleanup;
use App\Models\Group;
use App\Models\Message;
use App\Models\User;
use App\Support\MediaFiles;
use Aws\CommandInterface;
use Aws\Result;
use Aws\S3\Exception\S3Exception;
use Closure;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Promise\PromiseInterface;
use GuzzleHttp\Psr7\Response;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Psr\Http\Message\RequestInterface;
use Tests\TestCase;

/** Supabase switched on. Its files are in a fake disk, or `library()` answers instead of the network. */
abstract class SupabaseTestCase extends TestCase
{
    protected const string SECRET = 'very-secret-part';

    /** @var array<array{string, RequestInterface}> what the library wanted to send */
    protected array $sent = [];

    /** What the public address of the bucket answers. 400 is a private bucket. */
    protected int $publicStatus = 400;

    protected function setUp(): void
    {
        parent::setUp();
        $this->switchOn();
        // The first question makes the tables with a command of its own, whose output would replace that of the tested one.
        DB::scalar('select 1');
        // The computer that runs the tests may be full.
        config(['fanvoy.chat.minimum_free_bytes' => 0]);
        Http::fake(fn (Request $request) => str_contains($request->url(), '/object/public/')
            ? Http::response('', $this->publicStatus)
            : Http::response('Fanvoy', 206, ['Content-Type' => 'image/jpeg']));
    }

    protected function switchOn(bool $on = true): void
    {
        foreach (['endpoint' => 'https://abcd.storage.supabase.co/storage/v1/s3', 'region' => 'eu-central-1', 'key' => 'key-part', 'secret' => self::SECRET] as $name => $value) {
            config(["filesystems.disks.supabase.{$name}" => $on ? $value : '']);
        }
    }

    /**
     * The real library, without a network.
     *
     * @param  Closure(string, CommandInterface): (array<string, mixed>|string)  $answer  a result, or the code of an error
     */
    protected function library(Closure $answer): void
    {
        config(['filesystems.disks.supabase.handler' => function (CommandInterface $command, RequestInterface $request) use ($answer): PromiseInterface {
            $this->sent[] = [$command->getName(), $request];
            $result = $answer($command->getName(), $command);
            if (is_array($result)) {
                return Create::promiseFor(new Result($result));
            }

            return Create::rejectionFor(new S3Exception('https://abcd/photos/name.jpg', $command, $result === 'connection'
                ? ['connection_error' => true]
                : ['code' => $result, 'response' => new Response($result === 'NotFound' ? 404 : 403)]));
        }]);
        Storage::forgetDisk('supabase');
    }

    /** As after a move in the last hour, so that the next one asks nothing about the bucket. */
    protected function bucketIsKnown(): void
    {
        Cache::put('media:private', 'https://abcd.storage.supabase.co/storage/v1/object/public/fanvoy', 86400);
    }

    /** @return array<string> */
    protected function commands(): array
    {
        return array_column($this->sent, 0);
    }

    /** A file on this computer that is two minutes old. */
    protected function waits(string $path, string $bytes = 'bytes', int $minutes = 2): string
    {
        Storage::disk('local')->put($path, $bytes);
        touch(Storage::disk('local')->path($path), now()->subMinutes($minutes)->getTimestamp());

        return $path;
    }

    protected function moves(): void
    {
        MediaFiles::moveWaiting(Cleanup::named(...));
    }

    /** @return array<string> photos and videos only */
    protected function files(string $disk): array
    {
        return [...Storage::disk($disk)->files('photos'), ...Storage::disk($disk)->files('chat')];
    }

    protected function message(Group $group, User $sender, string $path): Message
    {
        return Message::query()->create([
            'id' => (string) Str::uuid(), 'group_id' => $group->id, 'sender_id' => $sender->id, 'text' => '', 'sent_at' => now(),
            'media_kind' => str_ends_with($path, 'jpg') ? 'photo' : 'video', 'media_path' => $path, 'media_width' => 40, 'media_height' => 30,
        ]);
    }
}
