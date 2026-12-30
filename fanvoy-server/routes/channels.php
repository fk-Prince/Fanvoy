<?php

declare(strict_types=1);

use App\Models\User;
use Illuminate\Support\Facades\Broadcast;

/**
 * Only your own channel. A socket that was opened earlier stays open after signing out, a suspension or deleting the
 * account. That is harmless because it never carries content, see App\Events\Changed: the app has to ask the API, which refuses.
 */
Broadcast::channel('user.{id}', fn (User $user, string $id): bool => $user->id === $id && $user->suspended_at === null, ['guards' => ['sanctum']]);
