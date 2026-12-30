<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\ServiceError;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Broadcast;

final class LiveController extends Controller
{
    /** Checked here first: the broadcaster fails on a malformed socket id and on encrypted channels, which are not in use. */
    public function authorizeChannel(Request $request): mixed
    {
        $socket = $request->input('socket_id');
        $channel = $request->input('channel_name');
        if (! is_string($socket) || preg_match('/^\d+\.\d+$/D', $socket) !== 1 || ! is_string($channel)) {
            throw new ServiceError('invalid');
        }
        if ($channel !== "private-user.{$request->user()->id}") {
            throw new ServiceError('not_allowed');
        }

        return Broadcast::auth($request);
    }
}
