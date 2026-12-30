<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Models\Report;
use App\Support\MediaFiles;
use Illuminate\Support\Str;

/**
 * The photo or video of a reported message, and the still picture of a video. There is no copy: the report names the same
 * files as the message, and a file stays as long as one of them does. {@see DeletedPeople::erase()} takes the names out of
 * the report. What a moderator's browser gets comes from {@see MediaFiles::answer()} with the `path`, which itself stays on the
 * server.
 */
final class ReportMedia
{
    /** By the ending the server gave the file. Nothing else is ever sent to a moderator's browser. */
    private const array KINDS = ['jpg' => 'photo', 'mp4' => 'video', 'mov' => 'video'];

    /** @return array{kind: 'photo'|'video', path: string}|null null when there is none, or its file is gone */
    public static function of(Report $report): ?array
    {
        return self::file($report->media_path);
    }

    /**
     * What members see in the chat until the video plays.
     *
     * @return array{kind: 'photo', path: string}|null
     */
    public static function still(Report $report): ?array
    {
        $still = self::file($report->media_poster_path);

        return ($still['kind'] ?? null) === 'photo' ? $still : null;
    }

    /** @return array{kind: 'photo'|'video', path: string}|null */
    private static function file(?string $path): ?array
    {
        $path = (string) $path;
        $kind = self::KINDS[Str::lower(pathinfo($path, PATHINFO_EXTENSION))] ?? null;

        return $kind === null || ! MediaFiles::exists($path) ? null : ['kind' => $kind, 'path' => $path];
    }
}
