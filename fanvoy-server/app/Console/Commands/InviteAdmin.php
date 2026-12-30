<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domain\Admin\Invitations;
use App\Models\Admin;
use App\Support\ServiceError;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/** How the first owner gets into the admin website. Everyone after that can be invited there. scripts/invite-admin.cmd runs it. */
final class InviteAdmin extends Command
{
    protected $signature = 'fanvoy:invite-admin {email : The address of the new admin} {--role=owner : owner or moderator}';

    protected $description = 'Print a sign-up link for the admin website';

    public function handle(): int
    {
        $email = Str::lower(trim((string) $this->argument('email')));
        $role = (string) $this->option('role');
        if (! Schema::hasTable('admin_invitations')) {
            return $this->refuse('not_ready');
        }
        if (! mb_check_encoding($email, 'UTF-8') || strlen($email) > 255 || filter_var($email, FILTER_VALIDATE_EMAIL) === false || ! in_array($role, Admin::ROLES, true)) {
            return $this->refuse('invalid');
        }
        try {
            $made = Invitations::make(null, $email, $role, __('admin.command.invite.note'));
        } catch (ServiceError) {
            return $this->refuse('exists');
        }
        $this->info(__('admin.command.invite.done', ['email' => $email, 'role' => __("admin.roles.{$role}"), 'days' => config('fanvoy.admin.invitation_days')]));
        $this->newLine();
        $this->line(Invitations::link($made['code']));
        $this->newLine();
        $this->line(__('admin.command.invite.hint'));

        return self::SUCCESS;
    }

    private function refuse(string $why): int
    {
        $this->error(__("admin.command.invite.{$why}"));

        return self::FAILURE;
    }
}
