<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Domain\Accounts\SuspensionFingerprints;
use App\Models\Admin;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use App\Support\ServiceError;
use App\Views\PhotoUrl;
use DateTimeInterface;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;

/** One thing that people reported, what a moderator can do about it, and who answers for it. For /admin and the admin API. */
final class ReportCase
{
    /** Reports about the app itself have no id. */
    public const string NO_ID = 'all';

    public const array ABOUT_A_PERSON = ['suspend', 'suspend_deleted'];

    public const array ACTIONS = ['review', 'close', 'delete_message', ...self::ABOUT_A_PERSON];

    /** @var array<string, array{id: string, name: string, user: ?User, suspended: bool, action: ?string, reported: bool}>|null */
    private ?array $people = null;

    private function __construct(public readonly ReportTarget $target) {}

    /** Null when nobody reported it. This is not a way to look things up. */
    public static function find(string $type, string $id): ?self
    {
        if (! in_array($type, ReportTarget::TYPES, true) || ! mb_check_encoding($id, 'UTF-8') || str_contains($id, "\0")) {
            return null;
        }
        $target = new ReportTarget($type, $id);

        return $target->reports()->exists() ? new self($target) : null;
    }

    /**
     * Those who answer for it, by id or by the made-up name of a deleted account.
     *
     * @return array<string, array{id: string, name: string, user: ?User, suspended: bool, action: ?string, reported: bool}>
     */
    public function people(): array
    {
        if ($this->people !== null) {
            return $this->people;
        }
        $ids = $this->target->people();
        $users = User::query()->whereKey(array_filter($ids, Str::isUuid(...)))->get()->keyBy('id');
        $reported = $this->target->type === 'user' || $users->isEmpty() ? [] : Report::query()->where('target_type', 'user')->whereIn('target_id', $users->modelKeys())
            ->distinct()->pluck('target_id')->flip()->all();
        $this->people = [];
        foreach ($ids as $id) {
            $user = $users->get($id);
            $isDeleted = DeletedPeople::isLabel($id);
            if ($user === null && ! $isDeleted) {
                continue;
            }
            $this->people[$id] = [
                'id' => $id, 'name' => $user === null ? $id : (string) $user->display_name, 'user' => $user,
                'suspended' => $isDeleted ? SuspensionFingerprints::isSuspended($id) : $user->suspended_at !== null,
                'action' => match (true) {
                    $isDeleted => SuspensionFingerprints::canSuspend($id) ? 'suspend_deleted' : null,
                    default => $user->suspended_at === null ? 'suspend' : null,
                },
                'reported' => isset($reported[$id]),
            ];
        }

        return $this->people;
    }

    /** @return array<string> what can be done about the reports or the message, not about a person */
    public function actions(): array
    {
        $open = $this->target->reports()->where('status', '<>', 'closed')->pluck('status');

        return array_keys(array_filter([
            'review' => $open->contains('received'),
            'close' => $open->isNotEmpty(),
            'delete_message' => $this->target->find() instanceof Message,
        ]));
    }

    /** Only for a reported person, and only a photo that others can see too. */
    public function photo(): ?string
    {
        $person = $this->target->type === 'user' ? $this->people()[$this->target->id]['user'] ?? null : null;

        return $person !== null && $person->suspended_at === null && Route::has('photo') && $person->setting('privacy', 'showPhoto') ? PhotoUrl::of($person) : null;
    }

    /** Whether this is someone the moderator was shown here, and still of the kind that the action is for. */
    public function isAbout(string $action, string $personId): bool
    {
        $person = $this->people()[$personId] ?? null;

        return $person !== null && ($person['user'] === null) === ($action === 'suspend_deleted');
    }

    /**
     * Throws `not_allowed` when it no longer applies, and `other_person` unless {@see isAbout()}.
     *
     * @param  value-of<self::ACTIONS>  $action
     * @param  string  $personId  the one the moderator was asked about, not whoever it would be now
     */
    public function act(Admin $admin, string $action, string $note, DateTimeInterface $seenUntil, string $personId): void
    {
        if (in_array($action, self::ABOUT_A_PERSON, true)) {
            $this->isAbout($action, $personId) || throw new ServiceError('other_person');
        }
        match ($action) {
            'review' => Moderation::review($admin, $this->target, $note),
            'close' => Moderation::close($admin, $this->target, $note, $seenUntil),
            'suspend' => Moderation::suspend($admin, $this->people()[$personId]['user'], $note),
            'suspend_deleted' => Moderation::suspendDeleted($admin, $personId, $note),
            'delete_message' => Moderation::deleteMessage($admin, $this->target, $note),
        };
    }
}
