<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Chat\Chat;
use App\Domain\Chat\ChatMedia;
use App\Http\Controllers\Controller;
use App\Support\MediaFiles;
use App\Support\ServiceError;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

final class ChatMediaController extends Controller
{
    public function store(Request $request, string $group): JsonResponse
    {
        [$file, $poster] = [$request->file('media'), $request->file('poster')];

        return new JsonResponse(Chat::send(
            $request->user()->id, $group, $request->post('clientId'), $request->post('text'),
            fn (): array => $file instanceof UploadedFile
                ? ChatMedia::store($file, $poster instanceof UploadedFile ? $poster : null)
                : throw new ServiceError('invalid'),
        ));
    }

    /** Answers with parts of the file too (`Range`). iPhones play a video only when they can ask for parts. */
    public function show(Request $request, string $message, string $viewer, string $file): BinaryFileResponse|RedirectResponse
    {
        $path = $request->hasValidSignature() ? ChatMedia::file($message, $viewer, $file) : null;

        // Kept never longer than the address itself works.
        return ($path === null ? null : MediaFiles::answer($path, $request->integer('expires') - now()->getTimestamp()))
            ?? throw new ServiceError('not_found');
    }
}
