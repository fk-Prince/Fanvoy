<?php

declare(strict_types=1);

namespace Tests\Feature\Admin;

use App\Domain\Safety\Reporting;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\Group;
use App\Models\Message;
use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

abstract class AdminTestCase extends TestCase
{
    protected const string PASSWORD = 'a long test password';

    protected function moderator(string $email = 'mod@example.com'): Admin
    {
        return Admin::query()->create(['name' => 'Mo Derator', 'email' => $email, 'password' => self::PASSWORD]);
    }

    protected function signedIn(): static
    {
        return $this->actingAs(Admin::query()->first() ?? $this->moderator(), 'admin');
    }

    protected function open(string $path): TestResponse
    {
        return $this->signedIn()->get("/admin{$path}");
    }

    protected function decide(string $path, string $note = 'Checked it twice', array $fields = []): TestResponse
    {
        return $this->signedIn()->post("/admin{$path}", ['note' => $note, ...$fields]);
    }

    protected function report(User $by, string $type, string $id, string $reason = 'spam', string $details = ''): void
    {
        Reporting::store($by, new ReportTarget($type, $id), $reason, $details);
    }

    protected function message(Group $group, User $sender, string $text): Message
    {
        return Message::query()->create([
            'id' => (string) Str::uuid(), 'group_id' => $group->id, 'sender_id' => $sender->id, 'text' => $text, 'sent_at' => now(),
        ]);
    }
}
