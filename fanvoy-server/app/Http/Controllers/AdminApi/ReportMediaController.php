<?php

declare(strict_types=1);

namespace App\Http\Controllers\AdminApi;

use App\Domain\Safety\ReportMedia;
use App\Http\Controllers\Controller;
use App\Models\Report;
use App\Support\MediaFiles;
use App\Support\ServiceError;
use Illuminate\Http\RedirectResponse;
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
        return Report::query()->find(Input::uuid($id)) ?? throw new ServiceError('not_found');
    }

    /** @param array{path: string}|null $media */
    private static function answer(?array $media): BinaryFileResponse|RedirectResponse
    {
        return ($media === null ? null : MediaFiles::answer($media['path'])) ?? throw new ServiceError('not_found');
    }
}
