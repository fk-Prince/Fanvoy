<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domain\Admin\Sessions;
use App\Models\Admin;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/** For an admin who forgot the password. There is no other way: no email is sent for admins. scripts/reset-admin-password.cmd runs it. */
final class ResetAdminPassword extends Command
{
    use AsksForPassword;

    protected $signature = 'fanvoy:reset-admin-password {email : The address the admin signs in with}';

    protected $description = 'Give an admin a new password';

    public function handle(): int
    {
        if (! Schema::hasTable('admin_tokens')) {
            $this->error(__('admin.command.invite.not_ready'));

            return self::FAILURE;
        }
        $admin = Admin::query()->firstWhere('email', Str::lower(trim((string) $this->argument('email'))));
        if ($admin === null) {
            return $this->refuse('unknown');
        }
        // An owner decided that, and a forgotten password must not undo it.
        if ($admin->deactivated_at !== null) {
            return $this->refuse('deactivated');
        }
        $password = $this->askForPassword($admin->email);
        if ($password === null) {
            return self::FAILURE;
        }
        Sessions::resetPassword($admin, $password);
        $this->info(__('admin.command.reset.done', ['email' => $admin->email]));

        return self::SUCCESS;
    }

    private function refuse(string $why): int
    {
        $this->error(__("admin.command.reset.{$why}"));

        return self::FAILURE;
    }
}
