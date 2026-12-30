<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Domain\Push\PushTokens;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class PushTokenController extends Controller
{
    public function store(Request $request): Response
    {
        PushTokens::register($request->user(), $request->json('token'), $request->json('platform'));

        return response()->noContent();
    }
}
