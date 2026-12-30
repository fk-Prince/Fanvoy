<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Domain\Safety\ReportMedia;
use App\Http\Controllers\Controller;
use App\Models\Report;
use App\Support\MediaFiles;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

final class ReportMediaController extends Controller
{
    /** By report and not by path or message, so that only what someone reported can be opened. */
    public function show(string $report): BinaryFileResponse|RedirectResponse
    {
        return self::answer(ReportMedia::of(self::find($report)));
    }

    public function still(string $report): BinaryFileResponse|RedirectResponse
    {
        return self::answer(ReportMedia::still(self::find($report)));
    }

    private static function find(string $id): Report
    {
        abort_unless(Str::isUuid($id), 404);

        return Report::query()->findOrFail($id);
    }

    /** @param array{path: string}|null $media */
    private static function answer(?array $media): BinaryFileResponse|RedirectResponse
    {
        // This answers Range too, without which no browser can jump inside a video. AdminHeaders adds no-store.
        return ($media === null ? null : MediaFiles::answer($media['path'])) ?? abort(404);
    }
}
