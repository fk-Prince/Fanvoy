<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Accounts\OwnProfileView;
use App\Domain\Accounts\ProfileRules;
use App\Domain\Accounts\Profiles;
use App\Http\Controllers\Controller;
use App\Views\ArtistView;
use App\Views\PublicUserView;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class ProfileController extends Controller
{
    public function __construct(private readonly Profiles $profiles) {}

    public function mine(Request $request): JsonResponse
    {
        $profile = OwnProfileView::of($request->user());

        // JsonResponse would turn null into {}.
        return $profile === null ? JsonResponse::fromJsonString('null') : new JsonResponse($profile);
    }

    public function save(Request $request): JsonResponse
    {
        $input = ProfileRules::check($request->all());
        $saved = $this->profiles->save($request->user(), $input);

        return new JsonResponse(OwnProfileView::of($saved));
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return new JsonResponse(PublicUserView::of($this->profiles->visibleTo($request->user(), $id)));
    }

    public function artists(): JsonResponse
    {
        return new JsonResponse($this->profiles->artists()->map(ArtistView::of(...))->all());
    }
}
