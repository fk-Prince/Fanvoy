<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Accounts\Photos;
use App\Http\Controllers\Controller;
use App\Support\MediaFiles;
use App\Support\ServiceError;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

final class PhotoController extends Controller
{
    public function __construct(private readonly Photos $photos) {}

    public function store(Request $request): JsonResponse
    {
        $request->validate(['photo' => ['required', 'file', 'max:5120']]);

        return new JsonResponse(['photoUri' => $this->photos->save($request->user(), $request->file('photo')->getContent())]);
    }

    public function destroy(Request $request): Response
    {
        $this->photos->remove($request->user());

        return response()->noContent();
    }

    public function show(Request $request, string $user, string $version): BinaryFileResponse|RedirectResponse
    {
        $path = $request->hasValidSignature() ? $this->photos->find($user, $version) : null;

        // Kept never longer than the address itself works.
        return ($path === null ? null : MediaFiles::answer($path, $request->integer('expires') - now()->getTimestamp()))
            ?? throw new ServiceError('not_found');
    }
}
