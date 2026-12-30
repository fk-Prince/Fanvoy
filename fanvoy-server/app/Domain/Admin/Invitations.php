<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use App\Domain\Accounts\Passwords;
use App\Domain\Safety\ModerationLog;
use App\Models\Admin;
use App\Models\AdminInvitation;
use App\Models\AdminToken;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use SensitiveParameter;

/** The only way to an account at the admin website. For one address, once, and only a hash of the code is stored. */
final class Invitations
{
    /** Then the address is forgotten too. */
    private const int KEEP_DAYS = 30;

    /**
     * @param  ?Admin  $by  null for the command on the server
     * @param  string  $email  in lower case and checked
     * @param  'owner'|'moderator'  $role
     * @return array{invitation: AdminInvitation, code: string}
     */
    public static function make(?Admin $by, string $email, string $role, string $note): array
    {
        // Said before anything is saved: without it the invitation would lead nowhere.
        if (config('fanvoy.admin.site_url') === '') {
            throw new RuntimeException('ADMIN_SITE_URL is missing in the file .env. Copy its line from .env.example.');
        }

        return DB::transaction(function () use ($by, $email, $role, $note): array {
            // Being deactivated at this moment also withdraws the invitations there are. This one must not come after that.
            if ($by !== null && Admin::query()->whereNull('deactivated_at')->where('role', 'owner')->sharedLock()->find($by->id) === null) {
                throw new ServiceError('not_allowed');
            }
            if (Admin::query()->where('email', $email)->exists()) {
                throw new ServiceError('invalid', ['fields' => ['email' => 'taken']]);
            }
            self::open()->where('email', $email)->update(['ended_at' => Iso::instant(now())]);
            $code = bin2hex(random_bytes(32));
            $invitation = AdminInvitation::query()->create([
                'email' => $email, 'role' => $role, 'code_hash' => self::hash($code), 'invited_by' => $by?->id,
                'expires_at' => now()->addDays(config('fanvoy.admin.invitation_days')),
            ]);
            ModerationLog::add($by, 'invite_admin', 'invitation', $invitation->id, $note);

            return ['invitation' => $invitation, 'code' => $code];
        });
    }

    /** The part after # is never sent to a server, so the code is in no access log and in no `Referer`. */
    public static function link(#[SensitiveParameter] string $code): string
    {
        return config('fanvoy.admin.site_url')."/sign-up#{$code}";
    }

    public static function find(#[SensitiveParameter] string $code): AdminInvitation
    {
        return self::byCode($code)?->first() ?? throw new ServiceError('not_found');
    }

    /** @return array{token: string, session: AdminToken} */
    public static function accept(#[SensitiveParameter] string $code, string $name, #[SensitiveParameter] string $password): array
    {
        self::find($code);
        // Slow on purpose, so before anything is locked.
        $hash = Passwords::hash($password);
        try {
            $admin = DB::transaction(function () use ($code, $name, $hash): Admin {
                // Locked: of two that come at the same moment, the second finds it used.
                $invitation = self::byCode($code)?->lockForUpdate()->first() ?? throw new ServiceError('not_found');
                $invitation->update(['ended_at' => now()]);
                $admin = Admin::query()->create(['email' => $invitation->email, 'name' => $name, 'password' => $hash, 'role' => $invitation->role]);
                ModerationLog::add($admin, 'accept_invitation', 'admin', $admin->id, '');

                return $admin;
            });
        } catch (UniqueConstraintViolationException) {
            // Someone made this admin with the command meanwhile.
            throw new ServiceError('not_found');
        }

        return Sessions::start($admin) ?? throw new ServiceError('credentials_wrong');
    }

    public static function withdraw(Admin $by, string $id, string $note): void
    {
        DB::transaction(function () use ($by, $id, $note): void {
            $ended = self::open()->whereKey($id)->update(['ended_at' => Iso::instant(now())]);
            if ($ended === 0) {
                throw new ServiceError(AdminInvitation::query()->whereKey($id)->exists() ? 'too_late' : 'not_found');
            }
            ModerationLog::add($by, 'revoke_invitation', 'invitation', $id, $note);
        });
    }

    /** Those an admin sent. For one who is deactivated. */
    public static function withdrawAllBy(string $adminId): void
    {
        self::open()->where('invited_by', $adminId)->update(['ended_at' => Iso::instant(now())]);
    }

    /** @return LengthAwarePaginator<int, AdminInvitation> those that can still be used, newest first */
    public static function page(): LengthAwarePaginator
    {
        return self::open()->with('inviter')->orderByDesc('created_at')->orderBy('id')->paginate(20);
    }

    /** Forgets the addresses in old ones. */
    public static function erase(): void
    {
        AdminInvitation::query()->where('expires_at', '<=', Iso::instant(now()->subDays(self::KEEP_DAYS)))->delete();
    }

    /** @return Builder<AdminInvitation> */
    private static function open(): Builder
    {
        return AdminInvitation::query()->whereNull('ended_at')->where('expires_at', '>', Iso::instant(now()));
    }

    /** @return ?Builder<AdminInvitation> null when it cannot be a code */
    private static function byCode(#[SensitiveParameter] string $code): ?Builder
    {
        // Looked up by its hash, so how long the database takes says nothing about the code.
        return preg_match('/^[0-9a-f]{64}$/D', $code) === 1 ? self::open()->where('code_hash', self::hash($code)) : null;
    }

    private static function hash(#[SensitiveParameter] string $code): string
    {
        return hash('sha256', $code);
    }
}
