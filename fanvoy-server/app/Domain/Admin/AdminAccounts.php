<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Safety\ModerationLog;
use App\Models\Admin;
use App\Support\ServiceError;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;

/** What owners do about other admins. Accounts are never deleted, so that the log keeps their names. */
final class AdminAccounts
{
    /** @return LengthAwarePaginator<int, Admin> active ones first */
    public static function page(): LengthAwarePaginator
    {
        return Admin::query()->orderByRaw('deactivated_at is not null')->orderBy('created_at')->orderBy('id')->paginate(20);
    }

    public static function deactivate(Admin $by, string $id, string $note): void
    {
        DB::transaction(function () use ($by, $id, $note): void {
            // Whoever asks is an active owner and never the one it is about, so there is always one left.
            $admin = self::locked($by, $id);
            if ($admin->id === $by->id) {
                throw new ServiceError('not_allowed');
            }
            if ($admin->deactivated_at !== null) {
                throw new ServiceError('too_late');
            }
            $admin->update(['deactivated_at' => now()]);
            Sessions::endAll($admin->id);
            Invitations::withdrawAllBy($admin->id);
            ModerationLog::add($by, 'deactivate_admin', 'admin', $admin->id, $note);
        });
    }

    public static function activate(Admin $by, string $id, string $note): void
    {
        DB::transaction(function () use ($by, $id, $note): void {
            $admin = self::locked($by, $id);
            if ($admin->deactivated_at === null) {
                throw new ServiceError('too_late');
            }
            $admin->update(['deactivated_at' => null]);
            ModerationLog::add($by, 'activate_admin', 'admin', $admin->id, $note);
        });
    }

    /** Both in one order, so that two owners who deactivate each other take turns, and the second is no longer one. */
    private static function locked(Admin $by, string $id): Admin
    {
        $admins = Admin::query()->whereKey([$by->id, $id])->orderBy('id')->lockForUpdate()->get();
        $now = $admins->find($by->id);
        if ($now === null || $now->deactivated_at !== null) {
            throw new ServiceError('not_signed_in');
        }
        if (! $now->isOwner()) {
            throw new ServiceError('not_allowed');
        }

        return $admins->find($id) ?? throw new ServiceError('not_found');
    }
}
