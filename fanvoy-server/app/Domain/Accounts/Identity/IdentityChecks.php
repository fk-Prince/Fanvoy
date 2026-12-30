<?php

declare(strict_types=1);

namespace App\Domain\Accounts\Identity;

use App\Domain\Accounts\Audience;
use App\Models\IdentityCheck;
use App\Models\User;
use App\Support\Changes;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

final class IdentityChecks
{
    /** Where the person goes to be checked. */
    public function start(User $user): string
    {
        [$name, $provider] = self::provider();
        if ($user->verification === 'provider') {
            throw new ServiceError('not_allowed');
        }
        $started = $provider->start($user);
        // The provider took its time. A check for a birth date that changed meanwhile is not kept, so its result counts for nothing.
        DB::transaction(function () use ($user, $name, $started): void {
            $row = User::query()->lockForUpdate()->find($user->id);
            if ($row === null || ! self::isSameDate($row->birth_date, $user->birth_date) || $row->verification === 'provider') {
                throw new ServiceError('not_allowed');
            }
            IdentityCheck::query()->create([
                'user_id' => $row->id, 'provider' => $name, 'reference' => $started->reference, 'status' => 'pending',
                'birth_date' => Iso::date($row->birth_date),
            ]);
        });

        return $started->url;
    }

    /** The only place that marks someone as verified. */
    public function receive(Request $request): void
    {
        [$name, $provider] = self::provider();
        $result = $provider->readWebhook($request);
        $find = fn () => IdentityCheck::query()->where('provider', $name)->where('reference', $result->reference);
        $userId = $find()->value('user_id');
        if ($userId === null || ! in_array($result->status, ['passed', 'failed'], true)) {
            return; // An account deleted since then, or no decision yet. The provider need not call again.
        }
        DB::transaction(function () use ($find, $result, $userId): void {
            // The person first, in the same order as saving a profile or deleting an account.
            $user = User::query()->lockForUpdate()->find($userId);
            $check = $find()->lockForUpdate()->first();
            // Only an open check can be decided, so an old call sent again changes nothing.
            if ($user === null || $check?->status !== 'pending') {
                return;
            }
            $isStale = ! self::isSameDate($check->birth_date, $user->birth_date);
            $check->update(['status' => $isStale ? 'cancelled' : $result->status, 'birth_date' => null]);
            if ($result->status === 'passed' && ! $isStale) {
                $user->update(['verification' => 'provider']);
                Changes::notify(Audience::of($user->id), ['profile']);
            }
        }, 3);
    }

    private static function isSameDate(?Carbon $a, ?Carbon $b): bool
    {
        return $a !== null && $b !== null && Iso::date($a) === Iso::date($b);
    }

    /** @return array{string, IdentityProvider} */
    private static function provider(): array
    {
        $name = (string) config('fanvoy.identity.provider');
        if ($name === '' || ! app()->bound("identity.{$name}")) {
            throw new ServiceError('method_unavailable');
        }

        return [$name, app("identity.{$name}")];
    }
}
