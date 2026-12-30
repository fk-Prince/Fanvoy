<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Accounts\Settings;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class SettingsController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return new JsonResponse(Settings::of($request->user()));
    }

    public function save(Request $request, Settings $settings): JsonResponse
    {
        $rules = [];
        foreach (Settings::NAMES as $group => $names) {
            foreach ($names as $name) {
                $rules["{$group}.{$name}"] = ['required', 'boolean:strict'];
            }
        }

        return new JsonResponse($settings->save($request->user(), $request->validate($rules)));
    }
}
