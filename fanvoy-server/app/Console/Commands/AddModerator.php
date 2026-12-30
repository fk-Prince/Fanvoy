<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Models\Admin;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/** Makes a moderator without an invitation, see InviteAdmin for the other way. There is no default one. */
final class AddModerator extends Command
{
    use AsksForPassword;

    protected $signature = 'fanvoy:admin {email : The address to sign in with} {name : The name shown in the log}';

    protected $description = 'Create a moderator for the pages at /admin';

    public function handle(): int
    {
        $email = Str::lower(trim((string) $this->argument('email')));
        $name = trim((string) $this->argument('name'));
        if (Validator::make(['email' => $email, 'name' => $name], ['email' => 'required|email|max:255', 'name' => 'required|max:80'])->fails()) {
            return $this->refuse('invalid');
        }
        if (Admin::query()->where('email', $email)->exists()) {
            return $this->refuse('exists');
        }
        $password = $this->askForPassword($email);
        if ($password === null) {
            return self::FAILURE;
        }
        // Someone has to be able to invite others on the website.
        $role = Admin::query()->where('role', 'owner')->whereNull('deactivated_at')->exists() ? 'moderator' : 'owner';
        Admin::query()->create(['email' => $email, 'name' => $name, 'password' => $password, 'role' => $role]);
        $this->info(__('admin.command.done'));

        return self::SUCCESS;
    }

    private function refuse(string $why): int
    {
        $this->error(__("admin.command.{$why}"));

        return self::FAILURE;
    }
}
