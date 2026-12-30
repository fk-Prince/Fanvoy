<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Models\Concert;
use App\Models\Group;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Str;

/** What a report is about. Everything here may be gone by the time a moderator looks. */
final readonly class ReportTarget
{
    public const array TYPES = ['user', 'group', 'message', 'concert', 'app'];

    public string $id;

    public function __construct(public string $type, string $id)
    {
        // One spelling, so that reports about one thing always end up together.
        $this->id = $type === 'app' ? '' : Str::lower($id);
    }

    public function find(): User|Group|Message|Concert|null
    {
        if (! Str::isUuid($this->id)) {
            return null;
        }

        return match ($this->type) {
            'user' => User::query()->whereKey($this->id)->whereNotNull('profile_completed_at')->first(),
            'group' => Group::query()->find($this->id),
            'message' => Message::query()->find($this->id),
            'concert' => Concert::query()->with(['venue', 'artists'])->find($this->id),
            default => null,
        };
    }

    /** @return Builder<Report> */
    public function reports(): Builder
    {
        return Report::query()->where('target_type', $this->type)->where('target_id', $this->id);
    }

    /**
     * Everyone who answers for it: themselves, the author of the message, or whoever organized the group when a report came
     * in. That can be several people, because the role can be handed over, so nobody may be guessed from the group itself.
     *
     * @return array<string> user ids, or made-up names of people who deleted the account
     */
    public function people(): array
    {
        return match ($this->type) {
            'user' => [$this->id],
            'message', 'group' => $this->reports()->orderByDesc('created_at')->orderByDesc('id')->get()
                ->map(self::author(...))->push($this->type === 'message' ? $this->find()?->sender_id : null)->filter()->unique()->values()->all(),
            default => [],
        };
    }

    /** Who answered for it at the moment of this report. */
    public static function author(Report $report): ?string
    {
        $evidence = Evidence::read($report);

        return is_array($evidence) ? $evidence['authorId'] ?? null : null;
    }
}
