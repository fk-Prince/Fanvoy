<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use App\Domain\Accounts\Cleanup;
use App\Domain\Accounts\PhotoEncoder;
use App\Domain\Accounts\Photos;
use App\Domain\Safety\Blocks;
use App\Models\Membership;
use App\Models\Message;
use App\Models\User;
use App\Support\MediaFiles;
use App\Support\ServiceError;
use Closure;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * The files of photos and videos in chats. They have random names, see {@see MediaFiles}, and only {@see file()} gives
 * them out. One left behind by a failure is removed by {@see Cleanup}.
 */
final class ChatMedia
{
    public const string FOLDER = MediaFiles::CHAT;

    private const int PHOTO_SIDE = 1600;

    private const int POSTER_SIDE = 800;

    /**
     * Takes seconds, so never call it inside a transaction.
     *
     * @return array{media_kind: 'photo'|'video', media_path: string, media_poster_path: ?string, media_width: int, media_height: int, media_duration_ms: ?int}
     */
    public static function store(UploadedFile $file, ?UploadedFile $poster): array
    {
        self::requireWhole($file);
        self::requireRoom();
        // What the bytes are. The name and the type come from the phone and can say anything.
        $start = (string) file_get_contents($file->getPathname(), length: 12);

        return match (true) {
            str_starts_with($start, "\xFF\xD8\xFF"), str_starts_with($start, "\x89PNG"), str_starts_with($start, 'RIFF') => self::storePhoto($file),
            substr($start, 4, 4) === 'ftyp' => self::storeVideo($file, $poster),
            default => throw new ServiceError('invalid'),
        };
    }

    /**
     * Only for files whose message was never stored. Once it is, a report may name the file too, and only
     * {@see Cleanup} may delete it.
     *
     * @param  array<string, mixed>  $columns  as `store` gave them
     */
    public static function discard(array $columns): void
    {
        // When this cannot be asked, the files stay, and the cleanup finds them.
        if (rescue(fn (): bool => Message::query()->where('media_path', $columns['media_path'])->exists(), true) === false) {
            MediaFiles::delete(array_filter([$columns['media_path'], $columns['media_poster_path']]));
        }
    }

    /** The file behind a signed address, for {@see MediaFiles::answer()}, or null when this person may not see it at this moment. */
    public static function file(string $messageId, string $viewerId, string $name): ?string
    {
        $message = Message::query()->find($messageId);
        $path = $message === null ? null : match ($name) {
            self::name($message) => $message->media_path,
            'poster.jpg' => $message->media_poster_path,
            default => null,
        };

        return $path !== null && self::maySee($message, $viewerId) && MediaFiles::exists($path) ? $path : null;
    }

    /** The last part of its address. Some players look at the ending. */
    public static function name(Message $message): string
    {
        return $message->media_kind.'.'.pathinfo((string) $message->media_path, PATHINFO_EXTENSION);
    }

    private static function maySee(Message $message, string $viewerId): bool
    {
        return User::query()->whereKey($viewerId)->whereNull('suspended_at')->exists()
            && Membership::query()->where('group_id', $message->group_id)->where('user_id', $viewerId)->where('status', 'member')->exists()
            && ! Blocks::between($viewerId, $message->sender_id);
    }

    /** @return array{media_kind: 'photo', media_path: string, media_poster_path: null, media_width: int, media_height: int, media_duration_ms: null} */
    private static function storePhoto(UploadedFile $file): array
    {
        if ($file->getSize() > config('fanvoy.chat.maximum_photo_bytes')) {
            throw new ServiceError('invalid');
        }
        $jpeg = self::toJpeg($file, self::PHOTO_SIDE);
        [$width, $height] = getimagesizefromstring($jpeg);
        $path = self::newPath('jpg');
        self::write($path, fn (): bool => MediaFiles::put($path, $jpeg));

        return ['media_kind' => 'photo', 'media_path' => $path, 'media_poster_path' => null, 'media_width' => $width, 'media_height' => $height, 'media_duration_ms' => null];
    }

    /** @return array{media_kind: 'video', media_path: string, media_poster_path: ?string, media_width: int, media_height: int, media_duration_ms: ?int} */
    private static function storeVideo(UploadedFile $file, ?UploadedFile $poster): array
    {
        if ($file->getSize() > config('fanvoy.chat.maximum_video_bytes')) {
            throw new ServiceError('media_too_large');
        }
        $video = VideoParts::clean($file->getPathname());
        $still = self::still($poster);
        $path = self::newPath($video['extension']);
        self::write($path, fn (): bool => MediaFiles::putFile($path, $file));
        $stillPath = $still === null ? null : self::newPath('jpg');
        if ($stillPath !== null && ! rescue(fn (): bool => MediaFiles::put($stillPath, $still), false)) {
            $stillPath = null;
        }

        return [
            'media_kind' => 'video', 'media_path' => $path, 'media_poster_path' => $stillPath,
            'media_width' => $video['width'], 'media_height' => $video['height'], 'media_duration_ms' => $video['durationMs'],
        ];
    }

    /** A video without a still picture is better than sending 50 MB again, so nothing that is wrong with it counts. */
    private static function still(?UploadedFile $poster): ?string
    {
        if ($poster === null || ! $poster->isValid() || $poster->getSize() > config('fanvoy.chat.maximum_photo_bytes')) {
            return null;
        }
        try {
            return self::toJpeg($poster, self::POSTER_SIDE);
        } catch (ServiceError) {
            return null;
        }
    }

    private static function toJpeg(UploadedFile $file, int $longestSide): string
    {
        return Photos::inTurn(fn (): string => PhotoEncoder::toJpeg($file->getContent(), $longestSide));
    }

    private static function requireWhole(UploadedFile $file): void
    {
        if (! $file->isValid()) {
            throw new ServiceError(match ($file->getError()) {
                UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => 'media_too_large',
                UPLOAD_ERR_NO_TMP_DIR, UPLOAD_ERR_CANT_WRITE, UPLOAD_ERR_EXTENSION => 'unknown',
                default => 'invalid',
            });
        }
    }

    private static function requireRoom(): void
    {
        $free = MediaFiles::freeBytes();
        if ($free !== null && $free < config('fanvoy.chat.minimum_free_bytes')) {
            Log::critical('Photos and videos in chats are refused: the disk of storage/app/private is almost full.');
            throw new ServiceError('unknown');
        }
    }

    /** @param  Closure(): bool  $put */
    private static function write(string $path, Closure $put): void
    {
        if (! rescue($put, false)) {
            MediaFiles::delete([$path]); // Perhaps half of it is there.
            throw new ServiceError('unknown');
        }
    }

    private static function newPath(string $extension): string
    {
        return self::FOLDER.'/'.Str::random(40).'.'.$extension;
    }
}
