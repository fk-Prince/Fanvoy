<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Domain\Concerts\Standing;
use App\Models\Concert;
use App\Models\Membership;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use App\Support\Changes;
use App\Support\ServiceError;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Reporting
{
    public const array REASONS = ['harassment', 'scam', 'fake', 'underage', 'unsafe', 'spam', 'other'];

    private const int TRIES = 3;

    /**
     * A block never stands in the way: people often block someone first and report them after.
     *
     * Whether a person, group or message is hidden from the reporter or does not exist must not show. So every
     * well-formed id gets the same answer, and a report about something that was never there, or that the reporter could
     * not have read, is not stored. Concerts are public and hide nobody.
     */
    public static function store(User $reporter, ReportTarget $about, string $reason, string $details): void
    {
        if ($about->type !== 'app' && ! Str::isUuid($about->id)) {
            throw new ServiceError('not_found');
        }
        for ($try = 1; $try <= self::TRIES; $try++) {
            if (DB::transaction(fn (): bool => self::tryToStore($reporter, $about, $reason, $details))) {
                return;
            }
        }
        throw new ServiceError('unknown');
    }

    /** @return bool false when the message or the account of someone in the evidence was deleted just now, and it has to be collected again */
    private static function tryToStore(User $reporter, ReportTarget $about, string $reason, string $details): bool
    {
        $target = $about->find();
        if ($target === null && $about->type === 'concert') {
            throw new ServiceError('not_found');
        }
        if ($about->type !== 'app' && ($target === null || ($target instanceof Message && ! self::couldRead($target, $reporter->id)))) {
            return true;
        }
        $evidence = Evidence::of($target, $reporter, $reason);
        $people = array_values(array_unique([$reporter->id, ...Evidence::people($evidence)]));
        // Deleting an account waits for this, and then finds the report. Without it their words could stay for good.
        $rows = User::query()->whereKey($people)->orderBy('id')->sharedLock()->pluck('suspended_at', 'id');
        // Suspended while this was on its way. Their report must not help to close a concert.
        if ($rows->get($reporter->id) !== null) {
            throw new ServiceError('account_suspended');
        }
        if ($rows->count() < count($people)) {
            return false;
        }
        $media = [];
        if ($target instanceof Message) {
            // Nobody can delete the message before this is stored, so there is always one of the two that keeps its files.
            // After the people, in the order in which deleting an account takes them. Reactions and pins do not wait.
            $row = Message::query()->lock('for key share')->find($target->id);
            if ($row === null) {
                return false;
            }
            // The sender's app chose the still picture of a video, so it can show something else and counts as much.
            $media = ['media_path' => $row->media_path, 'media_poster_path' => $row->media_poster_path];
        }
        $wasOpen = $target instanceof Concert && ! Standing::underReview($target);

        $report = Report::query()->create([
            'reporter_id' => $reporter->id, 'target_type' => $about->type, 'target_id' => $about->id,
            'reason' => $reason, 'details' => $details, 'evidence' => $evidence, ...$media,
        ]);
        DB::table('report_people')->insert(array_map(
            fn (string $id): array => ['report_id' => $report->id, 'person' => $id, 'is_reporter' => $id === $reporter->id], $people,
        ));

        if ($wasOpen && Standing::underReview($target)) {
            Changes::notify(ConcertReview::peopleOf($target->id), ['concerts', 'groups']);
        }

        return true;
    }

    /** A member reads the whole chat. Someone who left or was removed read it up to that moment. */
    public static function couldRead(Message $message, string $userId): bool
    {
        $membership = Membership::query()->where('group_id', $message->group_id)->where('user_id', $userId)->first();
        if ($membership === null) {
            return false;
        }
        if ($membership->status === 'member') {
            return true;
        }
        $end = null;
        foreach ($membership->history as $i => $change) {
            if ($change['status'] === 'member') {
                $end = $membership->history[$i + 1]['at'] ?? null;
            }
        }

        return $end !== null && $message->sent_at->lte(Carbon::parse($end));
    }
}
