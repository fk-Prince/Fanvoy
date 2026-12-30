<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use Illuminate\Support\Carbon;

/** How many errors the server wrote to its log. Only counts: what they say never leaves the server. */
final class LoggedErrors
{
    /** Of each file only the end is read, so that a huge one costs nothing. There are fewer lines in it than errors anyone would count. */
    private const int MOST_BYTES = 4 * 1024 * 1024;

    /** @return ?int null when the log is not a file here */
    public static function inOneDay(): ?int
    {
        $files = self::files((string) config('logging.default'));
        if ($files === null) {
            return null;
        }
        $since = now()->subDay();
        $count = 0;
        foreach (array_unique($files) as $file) {
            // Without a file nothing was logged.
            if (is_file($file)) {
                $count += self::count($file, $since);
            }
        }

        return $count;
    }

    /** @return ?list<string> */
    private static function files(string $channel): ?array
    {
        $config = config("logging.channels.{$channel}");
        switch ($config['driver'] ?? null) {
            case 'single':
                return [$config['path']];
            case 'daily':
                $path = pathinfo($config['path']);

                return array_map(fn (Carbon $day): string => "{$path['dirname']}/{$path['filename']}-{$day->format('Y-m-d')}.{$path['extension']}", [now()->subDay(), now()]);
            case 'stack':
                $all = array_filter(array_map(self::files(...), (array) $config['channels']), fn (?array $files): bool => $files !== null);

                return $all === [] ? null : array_merge(...array_values($all));
            default:
                return null;
        }
    }

    private static function count(string $file, Carbon $since): int
    {
        $stream = fopen($file, 'rb');
        fseek($stream, max(0, filesize($file) - self::MOST_BYTES));
        $from = $since->format('Y-m-d H:i:s');
        $count = 0;
        while (($line = fgets($stream, 8192)) !== false) {
            // Without those of the tests. As Laravel writes them: "[2026-12-28 09:30:00] production.ERROR: …". Times in one format compare as text.
            if (preg_match('/^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\] (?!testing\.)[^\s:]+\.(ERROR|CRITICAL|ALERT|EMERGENCY): /', $line, $found) === 1 && $found[1] >= $from) {
                $count++;
            }
        }
        fclose($stream);

        return $count;
    }
}
