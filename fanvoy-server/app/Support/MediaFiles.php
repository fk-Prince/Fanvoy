<?php

declare(strict_types=1);

namespace App\Support;

use Aws\CommandInterface;
use Aws\Exception\AwsException;
use Aws\Middleware;
use Closure;
use Illuminate\Filesystem\AwsS3V3Adapter;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Throwable;

/**
 * Where photos and videos are. Nothing else touches the disks. Every file is written to this computer first and works from
 * there. With Supabase switched on in .env, {@see moveWaiting()} takes it to a private bucket about a minute later.
 *
 * The order that keeps files safe, whatever happens at the same time:
 *  - Moving: upload, compare the size, and only then delete the file here. Whoever is reading it holds a shared lock, and
 *    then it stays for another minute. So a file that someone still needs is always in one place at least.
 *  - Deleting: the database first, then here, then Supabase. One file can be deleted here only once: when that was not the
 *    mover, it takes back what it uploaded, unless the database still names the file.
 *  - Reading: here first, otherwise Supabase. A file goes in that direction only, except in {@see bringBack()}.
 *  - Copying: here first, otherwise inside Supabase, for the same reason.
 *  - Two movers: the second one leaves at once. Together they would each take the other for someone who deletes.
 *  - Anything that is interrupted leaves a file too many, never one too few. The cleanup finds it a day later.
 */
final class MediaFiles
{
    public const string PHOTOS = 'photos';

    public const string CHAT = 'chat';

    private const array FOLDERS = [self::PHOTOS, self::CHAT];

    private const array TYPES = ['jpg' => 'image/jpeg', 'mp4' => 'video/mp4', 'mov' => 'video/quicktime'];

    /** How long an address of Supabase works. */
    private const int ADDRESS_SECONDS = 600;

    /** How long a phone may go on using one without asking here again. Shorter than it works. */
    private const int KEEP_ADDRESS_SECONDS = 300;

    /** On the local disk. Only one program moves files at a time. */
    private const string TURN = 'mover.lock';

    /** On the local disk. While it is there, nothing goes to Supabase. */
    private const string STAY = 'stay-here';

    /** On the local disk. While it is there, some files are only in Supabase, also when that is switched off. */
    private const string AWAY = 'in-supabase';

    /** In Supabase. Says which database the bucket belongs to. */
    private const string OWNER = 'owner.txt';

    private const string STATE = 'media:state';

    /** The public address of the bucket that was found to be private in the last hour. */
    private const string PRIVATE = 'media:private';

    private const string WARNED = 'media:warned';

    public static function put(string $path, string $bytes): bool
    {
        return self::local()->put($path, $bytes);
    }

    public static function putFile(string $path, UploadedFile $file): bool
    {
        return self::local()->putFileAs(dirname($path), $file, basename($path)) !== false;
    }

    /** True when copied, false when that failed, null when there is no such file. */
    public static function copy(string $from, string $to): ?bool
    {
        if (self::local()->exists($from)) {
            if (self::local()->copy($from, $to)) {
                return true;
            }
            self::local()->delete($to); // Perhaps half of it is there.
        }
        // Looked at again below: it may have moved at this moment.
        $remote = self::remote();
        if ($remote === null) {
            return self::local()->exists($from) || self::isSomeAway() ? false : null;
        }
        try {
            return $remote->copy($from, $to);
        } catch (Throwable $error) {
            return self::reason($error) !== 'unreachable' && rescue(fn (): bool => self::isNowhere($remote, $from), false, false) ? null : false;
        }
    }

    /** Fails when that is not certain: Supabase says "not found" also when the bucket itself is gone. */
    private static function isNowhere(FilesystemAdapter $remote, string $path): bool
    {
        if (self::local()->exists($path) || $remote->fileExists($path)) {
            return false;
        }
        $remote instanceof AwsS3V3Adapter && $remote->getClient()->headBucket(['Bucket' => self::setting('bucket')]);

        return true;
    }

    /**
     * Never call it before the database has forgotten these files. A queue worker deletes them in Supabase, so that nobody
     * waits for it.
     *
     * @param  array<string>  $paths
     */
    public static function delete(array $paths): void
    {
        $paths = array_values($paths);
        if ($paths === []) {
            return;
        }
        rescue(fn () => self::local()->delete($paths));
        if (self::isOn()) {
            rescue(fn () => Bus::dispatch(new DeleteFromSupabase($paths)));
        }
    }

    /** @param  array<string>  $paths */
    public static function deleteInSupabase(array $paths): void
    {
        $remote = self::remote();
        $remote === null || self::deleteAll($remote, $paths);
    }

    /**
     * One that fails does not keep the others. Its error comes at the end.
     *
     * @param  array<string>  $paths
     */
    private static function deleteAll(FilesystemAdapter $disk, array $paths): void
    {
        $last = null;
        foreach ($paths as $path) {
            try {
                $disk->delete($path);
            } catch (Throwable $error) {
                // Perhaps an error in Supabase, but just what we want.
                if (! in_array($reason = self::reason($error), ['NoSuchKey', 'NotFound', 'HTTP 404'], true)) {
                    $last = $error;
                }
                if ($reason === 'unreachable') {
                    break;
                }
            }
        }
        $last === null || throw $last;
    }

    /** With Supabase on, it is not asked: then a file that is not here should be there. */
    public static function exists(string $path): bool
    {
        return self::local()->exists($path) || self::isOn();
    }

    public static function type(string $path): string
    {
        return self::TYPES[Str::lower(pathinfo($path, PATHINFO_EXTENSION))] ?? 'application/octet-stream';
    }

    /**
     * The file itself (also parts of it, `Range`), or the way to a Supabase address that works for ten minutes, or null when
     * there is none. It checks no permission: do that first.
     *
     * @param  int  $keepSeconds  how long the browser or phone may keep the file
     */
    public static function answer(string $path, int $keepSeconds = 0): BinaryFileResponse|RedirectResponse|null
    {
        $cache = fn (int $seconds): string => $seconds > 0 ? "private, max-age={$seconds}" : 'private, no-store';
        if (! self::holdForReading($path)) {
            $address = self::remote()?->temporaryUrl($path, now()->addSeconds(self::ADDRESS_SECONDS));

            return $address === null ? null : new RedirectResponse($address, 302, [
                'Cache-Control' => $cache(min($keepSeconds, self::KEEP_ADDRESS_SECONDS)),
                'Referrer-Policy' => 'no-referrer',
            ]);
        }
        $answer = new BinaryFileResponse(self::local()->path($path), 200, [
            'Content-Type' => self::type($path),
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "default-src 'none'; sandbox",
            'Cache-Control' => $cache($keepSeconds),
        ], public: false);
        // A file never changes, so its name is enough. The name itself stays on the server.
        $answer->setEtag(substr(hash('sha256', $path), 0, 32));
        $answer->isNotModified(request());

        return $answer;
    }

    /** The only other place that pages may load pictures from, or null. */
    public static function supabaseOrigin(): ?string
    {
        if (! self::isOn()) {
            return null;
        }
        $parts = parse_url((string) self::setting('endpoint'));

        return isset($parts['scheme'], $parts['host'])
            ? $parts['scheme'].'://'.$parts['host'].(isset($parts['port']) ? ':'.$parts['port'] : '') : null;
    }

    public static function freeBytes(): ?int
    {
        $free = @disk_free_space(self::local()->path(''));

        return $free === false ? null : (int) $free;
    }

    /**
     * For the admin website. Asks nobody: with Supabase on, it says how the last move went.
     *
     * @return array{mode: 'local'|'supabase', ok: bool, waitingFiles: int, freeBytes: ?int}
     */
    public static function health(): array
    {
        $free = self::freeBytes();
        $hasRoom = $free === null || $free >= config('fanvoy.chat.minimum_free_bytes');
        if (! self::isOn()) {
            return ['mode' => 'local', 'ok' => $hasRoom && ! self::isSomeAway(), 'waitingFiles' => 0, 'freeBytes' => $free];
        }
        $state = rescue(fn (): array => self::state(), [], false);
        // The scheduler looks every minute. A video can take some.
        $isRecent = ($state['at'] ?? 0) > now()->subMinutes(15)->getTimestamp();

        return ['mode' => 'supabase', 'ok' => $hasRoom && $isRecent && $state['ok'], 'waitingFiles' => $state['waiting'] ?? 0, 'freeBytes' => $free];
    }

    public static function isOn(): bool
    {
        return self::missing() === [];
    }

    /** @return array<string> the names in .env without a value; all of them when Supabase is switched off */
    public static function missing(): array
    {
        return array_keys(array_filter([
            'SUPABASE_S3_ENDPOINT' => self::setting('endpoint'), 'SUPABASE_S3_REGION' => self::setting('region'),
            'SUPABASE_S3_KEY' => self::setting('key'), 'SUPABASE_S3_SECRET' => self::setting('secret'), 'SUPABASE_BUCKET' => self::setting('bucket'),
        ], fn (mixed $value): bool => blank($value)));
    }

    /**
     * Deletes files that nobody has any more. A day old at least, so an upload that is still being saved is safe.
     *
     * @param  Closure(string, array<string>): array<string>  $named  those of the given files of a folder that must stay.
     *                                                                When it fails, nothing more is deleted.
     */
    public static function deleteUnneeded(Closure $named): void
    {
        $before = now()->subDay()->getTimestamp();
        $clean = function (FilesystemAdapter $disk) use ($named, $before): void {
            $unneeded = [];
            // The last one only holds what a check that was interrupted has left.
            foreach ([...self::FOLDERS, 'check'] as $folder) {
                foreach (array_chunk(self::filesBefore($disk, $folder, $before), 500) as $paths) {
                    array_push($unneeded, ...array_diff($paths, $named($folder, $paths)));
                }
            }
            self::deleteAll($disk, $unneeded);
        };
        $clean(self::local());
        // Last, and it may fail: then the next run tries again.
        if (($remote = self::remote()) !== null) {
            try {
                self::requireOwn($remote);
                $clean($remote);
            } catch (Throwable $error) {
                self::warn($error, null);
            }
        }
    }

    /**
     * Takes finished files to Supabase. Runs every minute, see the top of this class.
     *
     * @param  Closure(string, array<string>): array<string>  $named  as for `deleteUnneeded`
     */
    public static function moveWaiting(Closure $named, int $seconds = 50): void
    {
        $remote = self::remote();
        if ($remote === null) {
            // Switched off, so what `bringBack` left has done its work.
            self::local()->exists(self::STAY) && self::local()->delete(self::STAY);

            return;
        }
        $turn = self::takeTurn(wait: false);
        if ($turn === null) {
            return;
        }
        try {
            $state = self::state();
            $waiting = self::waiting();
            if (self::local()->exists(self::STAY)) {
                self::remember(['ok' => true] + $state, count($waiting));

                return;
            }
            $now = now()->getTimestamp();
            if ($now < $state['next'] || ($waiting === [] && $state['ok'] && $now < $state['asked'] + 600)) {
                self::remember($state, count($waiting));

                return;
            }
            // After a failure in another order, so that a few files Supabase refuses cannot keep all others waiting.
            $error = self::moveAll($remote, $state['failures'] > 0 ? Arr::shuffle($waiting) : $waiting, $named, $seconds);
            $left = count(self::waiting());
            if ($error === null) {
                Cache::forget(self::WARNED);
                Cache::forget(self::WARNED.':public');
                self::remember(['ok' => true, 'why' => null, 'failures' => 0, 'next' => 0, 'asked' => $now], $left);
            } else {
                // Waits 1, 2, 4 and at most 30 minutes, so that a large file is not sent in vain all day.
                $failures = $state['failures'] + 1;
                self::remember(['ok' => false, 'why' => self::reason($error), 'failures' => $failures, 'next' => $now + 60 * min(30, 2 ** min($failures - 1, 5)), 'asked' => $now], $left);
                self::warn($error, $left);
            }
        } finally {
            fclose($turn);
        }
    }

    /**
     * Brings all files back to this computer, for an owner who wants to switch Supabase off. Nothing is deleted there. From
     * then on new files stay here too, until it is switched off, or until `stayHere(false)`.
     *
     * @return array{brought: int, failed: int, noRoom: bool}
     */
    public static function bringBack(): array
    {
        $done = ['brought' => 0, 'failed' => 0, 'noRoom' => false];
        $remote = self::remote() ?? throw new RuntimeException('Supabase is off.');
        self::stayHere(true);
        // First let a running mover finish: the file it holds is not in the list below yet.
        $turn = self::takeTurn(wait: true);
        try {
            $inARow = 0;
            foreach (self::FOLDERS as $folder) {
                foreach ($remote->getDriver()->listContents($folder, false) as $item) {
                    // What is here is whole. What is there may be cut off, see `move`.
                    if (! $item->isFile() || self::local()->exists($item->path())) {
                        continue;
                    }
                    if ((self::freeBytes() ?? PHP_INT_MAX) < $item->fileSize() + config('fanvoy.chat.minimum_free_bytes')) {
                        return ['noRoom' => true] + $done;
                    }
                    if (rescue(fn (): bool => self::download($remote, $item->path(), (int) $item->fileSize()), false, false)) {
                        $done['brought']++;
                        $inARow = 0;
                    } else {
                        $done['failed']++;
                        if (++$inARow === 3) {
                            return $done;
                        }
                    }
                }
            }

            $done['failed'] === 0 && self::local()->delete(self::AWAY);

            return $done;
        } finally {
            fclose($turn);
        }
    }

    public static function isSomeAway(): bool
    {
        return self::local()->exists(self::AWAY);
    }

    /** Ends the wait after a failed move. Returns the short code of why it failed, or null when the last one did not fail. */
    public static function tryAgainNow(): ?string
    {
        $state = self::state();
        if ($state['why'] !== null) {
            self::remember(['next' => 0] + $state, $state['waiting']);
        }

        return $state['why'];
    }

    public static function stayHere(bool $stay): void
    {
        $stay ? self::local()->put(self::STAY, '') : self::local()->delete(self::STAY);
    }

    public static function staysHere(): bool
    {
        return self::local()->exists(self::STAY);
    }

    public static function countWaiting(): int
    {
        return count(self::waiting());
    }

    /** Whether Supabase answers and takes the key. One short request. */
    public static function answers(): bool
    {
        try {
            self::remote()?->fileExists('check/none.jpg');

            return self::isOn();
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * Tries everything Fanvoy needs, with a tiny file.
     *
     * @return array{step: string, why: string}|null null when all of it works. `why` never holds a key or an address.
     */
    public static function check(): ?array
    {
        $remote = self::remote() ?? throw new RuntimeException('Supabase is off.');
        [$path, $copy] = [self::probeName(), self::probeName()];
        $bytes = 'Fanvoy storage check';
        $step = 'upload';
        Cache::forget(self::PRIVATE);
        try {
            self::upload($remote, $path, $bytes);
            $step = 'size';
            self::requireThat($remote->size($path) === strlen($bytes));
            $step = 'list';
            self::requireThat(in_array($path, $remote->files('check'), true));
            $step = 'read';
            $answer = self::http()->withHeader('Range', 'bytes=0-5')->get($remote->temporaryUrl($path, now()->addMinute()));
            self::requireThat($answer->status() === 206 && $answer->body() === 'Fanvoy', 'HTTP '.$answer->status());
            self::requireThat(str_starts_with($answer->header('Content-Type'), 'image/jpeg'), 'type');
            $step = 'private';
            self::requireThat(! self::opensPublicly($path), 'public');
            $step = 'copy';
            $remote->copy($path, $copy);
            self::requireThat($remote->size($copy) === strlen($bytes));
            $step = 'delete';
            $remote->delete([$path, $copy]);
            self::requireThat(! $remote->fileExists($path) && ! $remote->fileExists($copy));
            $step = 'owner';
            self::requireOwn($remote, claim: false);
            Cache::put(self::PRIVATE, self::publicAddress(), 3600);

            return null;
        } catch (Throwable $error) {
            if (! in_array($step, ['delete', 'owner'], true) && self::reason($error) !== 'unreachable') {
                rescue(fn () => $remote->delete([$path, $copy]), report: false);
            }

            return ['step' => $step, 'why' => self::reason($error)];
        }
    }

    /**
     * Returns the last failure, or null.
     *
     * @param  array<string>  $paths
     * @param  Closure(string, array<string>): array<string>  $named
     */
    private static function moveAll(FilesystemAdapter $remote, array $paths, Closure $named, int $seconds): ?Throwable
    {
        $until = microtime(true) + $seconds;
        $last = null;
        $inARow = 0;
        try {
            if ($paths === []) {
                $remote->fileExists('check/none.jpg');

                return null;
            }
            self::requirePrivate($remote);
        } catch (Throwable $error) {
            return $error;
        }
        foreach ($paths as $path) {
            if (microtime(true) > $until || self::staysHere()) {
                break;
            }
            try {
                self::move($remote, $path, $named);
                $inARow = 0;
            } catch (Throwable $error) {
                $last = $error;
                if (++$inARow === 3 || self::reason($error) === 'unreachable') {
                    break;
                }
            }
        }

        return $last;
    }

    /** @param  Closure(string, array<string>): array<string>  $named */
    private static function move(FilesystemAdapter $remote, string $path, Closure $named): void
    {
        $file = self::local()->path($path);
        $size = @filesize($file);
        if ($size === false) {
            return;
        }
        // It is there already when someone was reading it here the last time.
        if (self::sizeOf($remote, $path) !== $size) {
            $stream = @fopen($file, 'rb');
            if ($stream === false) {
                return;
            }
            try {
                self::upload($remote, $path, $stream);
            } finally {
                is_resource($stream) && fclose($stream);
            }
            self::requireThat($remote->size($path) === $size, 'size');
        }

        self::requireThat(self::isSomeAway() || self::local()->put(self::AWAY, ''), 'local');
        $mine = @fopen($file, 'rb');
        if ($mine !== false) {
            $isDeleted = flock($mine, LOCK_EX | LOCK_NB) && @unlink($file);
            fclose($mine);
            if ($isDeleted) {
                return;
            }
        }
        clearstatcache(true, $file);
        // Still here: someone is reading it, so the next run looks again. Otherwise someone deleted it during the upload.
        if (! is_file($file) && $named(dirname($path), [$path]) === []) {
            $remote->delete($path);
        }
    }

    /** @param  string|resource  $body */
    private static function upload(FilesystemAdapter $remote, string $path, mixed $body): void
    {
        $remote->getDriver()->{is_string($body) ? 'write' : 'writeStream'}($path, $body, [
            'ContentType' => self::type($path),
            // In one piece: an upload in parts that breaks off leaves parts behind, which nobody sees and which take room.
            'mup_threshold' => PHP_INT_MAX,
            // 50 MB takes minutes at home. It ends when nothing moves any more.
            'before_upload' => static function (CommandInterface $command): void {
                $command['@http'] = ['timeout' => 900, 'curl' => [CURLOPT_LOW_SPEED_LIMIT => 1024, CURLOPT_LOW_SPEED_TIME => 30]] + ($command['@http'] ?? []);
            },
        ]);
    }

    private static function download(FilesystemAdapter $remote, string $path, int $size): bool
    {
        $stream = $remote->readStream($path);
        // Under another name until it is whole.
        $isWhole = self::local()->writeStream('incoming.part', $stream) && self::local()->size('incoming.part') === $size;
        is_resource($stream) && fclose($stream);

        return $isWhole && self::local()->move('incoming.part', $path);
    }

    private static function sizeOf(FilesystemAdapter $remote, string $path): ?int
    {
        return $remote->fileExists($path) ? $remote->size($path) : null;
    }

    /** Once an hour. A file in a public bucket could be opened by anyone who gets hold of its name. */
    private static function requirePrivate(FilesystemAdapter $remote): void
    {
        if (Cache::get(self::PRIVATE) === self::publicAddress()) {
            return;
        }
        $path = self::probeName();
        self::upload($remote, $path, 'Fanvoy storage check');
        try {
            self::requireThat(! self::opensPublicly($path), 'public');
        } finally {
            rescue(fn () => $remote->delete($path), report: false);
        }
        self::requireOwn($remote);
        Cache::put(self::PRIVATE, self::publicAddress(), 3600);
    }

    /**
     * The cleanup of another database, such as one of a test server with a copy of .env, would take every file here for
     * unneeded. The first database that uses the bucket writes its mark into it.
     */
    private static function requireOwn(FilesystemAdapter $remote, bool $claim = true): void
    {
        $mark = hash('sha256', DB::scalar('select system_identifier::text || current_database() from pg_control_system()'));
        if ($remote->fileExists(self::OWNER)) {
            self::requireThat($remote->get(self::OWNER) === $mark, 'owner');
        } elseif ($claim) {
            self::upload($remote, self::OWNER, $mark);
        }
    }

    /** Fails when the answer is unclear. */
    private static function opensPublicly(string $path): bool
    {
        $address = self::publicAddress().'/'.$path;
        // Supabase has two names for one project.
        foreach (array_unique([$address, str_replace('.storage.supabase.', '.supabase.', $address)]) as $url) {
            $status = self::http()->withoutRedirecting()->get($url)->status();
            if ($status < 400) {
                return true;
            }
            self::requireThat($status < 500 && ! in_array($status, [408, 429], true), 'HTTP '.$status);
        }

        return false;
    }

    private static function publicAddress(): string
    {
        return Str::before((string) self::setting('endpoint'), '/s3').'/object/public/'.self::setting('bucket');
    }

    private static function http(): PendingRequest
    {
        return Http::connectTimeout(3)->timeout(10);
    }

    private static function probeName(): string
    {
        return 'check/'.Str::random(40).'.jpg';
    }

    private static function requireThat(bool $isSo, string $otherwise = 'different'): void
    {
        $isSo || throw new RuntimeException($otherwise);
    }

    /** A short code. Messages of the libraries hold addresses and names of files. */
    private static function reason(Throwable $error): string
    {
        for ($cause = $error; $cause !== null; $cause = $cause->getPrevious()) {
            if ($cause instanceof ConnectionException || ($cause instanceof AwsException && $cause->isConnectionError())) {
                return 'unreachable';
            }
            if ($cause instanceof AwsException) {
                return $cause->getAwsErrorCode() ?? 'HTTP '.($cause->getStatusCode() ?? '?');
            }
            if ($cause::class === RuntimeException::class) {
                return $cause->getMessage();
            }
        }

        return class_basename($error);
    }

    /** Once in six hours for as long as it lasts, not every minute. */
    private static function warn(Throwable $error, ?int $waiting): void
    {
        $reason = self::reason($error);
        $about = in_array($reason, ['public', 'owner'], true) ? ":{$reason}" : ($waiting === null ? ':cleanup' : '');
        if (! Cache::add(self::WARNED.$about, true, 6 * 3600)) {
            return;
        }
        if ($reason === 'owner') {
            Log::critical('The Supabase bucket belongs to another Fanvoy database, so nothing is moved to it or cleaned up in it. For what to do, run: php artisan fanvoy:storage-check');

            return;
        }
        if ($reason === 'public') {
            Log::critical('The Supabase bucket is PUBLIC, so no photos and videos are moved to it. Make it private, then run: php artisan fanvoy:storage-check');

            return;
        }
        Log::error($waiting === null
            ? 'Files that nobody needs could not be deleted in Supabase. The next cleanup tries again.'
            : 'Photos and videos could not be moved to Supabase. They stay on this computer, work as usual and are tried again. For the reason, run: php artisan fanvoy:storage-check',
            ['reason' => $reason, 'waiting' => $waiting]);
    }

    /** @return array{ok: bool, why: ?string, waiting: int, at: int, failures: int, next: int, asked: int} */
    private static function state(): array
    {
        return Cache::get(self::STATE) ?? ['ok' => false, 'why' => null, 'waiting' => 0, 'at' => 0, 'failures' => 0, 'next' => 0, 'asked' => 0];
    }

    /** @param  array<string, bool|int|string|null>  $state */
    private static function remember(array $state, int $waiting): void
    {
        Cache::put(self::STATE, ['waiting' => $waiting, 'at' => now()->getTimestamp()] + $state, 86400);
    }

    /** @return array<string> files that are surely whole, oldest first */
    private static function waiting(): array
    {
        $files = [];
        foreach (self::FOLDERS as $folder) {
            array_push($files, ...self::filesBefore(self::local(), $folder, now()->subMinute()->getTimestamp()));
        }

        return $files;
    }

    /**
     * With the dates from the listing itself, so without a request for each file.
     *
     * @return array<string>
     */
    private static function filesBefore(FilesystemAdapter $disk, string $folder, int $before): array
    {
        $dates = [];
        foreach ($disk->getDriver()->listContents($folder, false) as $item) {
            // Without a date it could be new, so it stays.
            if ($item->isFile() && ($item->lastModified() ?? PHP_INT_MAX) < $before) {
                $dates[$item->path()] = $item->lastModified();
            }
        }
        asort($dates);

        return array_map(strval(...), array_keys($dates));
    }

    /** @return resource|null the turn ends when it is closed, also when the program is stopped */
    private static function takeTurn(bool $wait): mixed
    {
        self::local()->makeDirectory('');
        $turn = fopen(self::local()->path(self::TURN), 'c');
        if ($turn === false || ! flock($turn, $wait ? LOCK_EX : LOCK_EX | LOCK_NB)) {
            $turn === false || fclose($turn);

            return $wait ? throw new RuntimeException('busy') : null;
        }

        return $turn;
    }

    /** False when it is not here. Otherwise the mover leaves it alone until the answer is sent. */
    private static function holdForReading(string $path): bool
    {
        $file = self::local()->path($path);
        $handle = self::local()->exists($path) ? @fopen($file, 'rb') : false;
        if ($handle === false) {
            return false;
        }
        flock($handle, LOCK_SH);
        app()->terminating(static fn () => is_resource($handle) && fclose($handle));
        clearstatcache(true, $file);

        return is_file($file);
    }

    private static function local(): FilesystemAdapter
    {
        return Storage::disk('local');
    }

    private static function remote(): ?FilesystemAdapter
    {
        if (! self::isOn()) {
            return null;
        }
        $disk = Storage::disk('supabase');
        if ($disk instanceof AwsS3V3Adapter) {
            // Supabase knows no permissions for single files, and the library always sends one.
            $handlers = $disk->getClient()->getHandlerList();
            $handlers->remove('without-acl');
            $handlers->appendInit(Middleware::mapCommand(static function (CommandInterface $command): CommandInterface {
                unset($command['ACL']);

                return $command;
            }), 'without-acl');
        }

        return $disk;
    }

    private static function setting(string $name): mixed
    {
        return config("filesystems.disks.supabase.{$name}");
    }
}
