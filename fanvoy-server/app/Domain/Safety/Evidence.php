<?php

declare(strict_types=1);

namespace App\Domain\Safety;

use App\Models\Concert;
use App\Models\Group;
use App\Models\Message;
use App\Models\Report;
use App\Models\User;
use App\Support\Iso;
use App\Views\ConcertView;
use App\Views\PublicUserView;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Collection;

/** What was there when someone reported it. Kept encrypted, and only read on the page of that report. */
final class Evidence
{
    private const int MESSAGES_AROUND = 3;

    /** @return ?array<string, mixed> */
    public static function of(User|Group|Message|Concert|null $target, User $reporter, string $reason): ?array
    {
        return match (true) {
            $target instanceof User => self::person($target, $reason),
            $target instanceof Group => self::group($target),
            $target instanceof Message => self::message($target, $reporter, $reason),
            $target instanceof Concert => self::concert($target),
            default => null,
        };
    }

    /** @return array<string, mixed>|false|null false when it cannot be decrypted */
    public static function read(Report $report): array|false|null
    {
        try {
            return $report->evidence;
        } catch (DecryptException) {
            return false;
        }
    }

    /**
     * Everyone whose words or name are in it.
     *
     * @param  ?array<string, mixed>  $evidence
     * @return array<string> user ids
     */
    public static function people(?array $evidence): array
    {
        return array_values(array_unique(array_filter([
            $evidence['authorId'] ?? null, $evidence['groupBy'] ?? null, ...array_column($evidence['messages'] ?? [], 'authorId'),
        ])));
    }

    /**
     * For a deleted account: the made-up label takes the place of the id, and nobody's name is left.
     *
     * @param  array<string, mixed>  $evidence
     * @return array<string, mixed>
     */
    public static function withoutName(array $evidence, string $userId, string $label): array
    {
        $nobody = __('accounts.deleted_person');
        if (($evidence['authorId'] ?? null) === $userId) {
            $evidence['authorId'] = $label;
            foreach (['name' => $nobody, 'organizer' => $nobody, ...(isset($evidence['venue']) ? [] : ['city' => '', 'country' => null])] as $field => $value) {
                if (array_key_exists($field, $evidence)) {
                    $evidence[$field] = $value;
                }
            }
        }
        if (($evidence['groupBy'] ?? null) === $userId) {
            $evidence['groupBy'] = $label;
        }
        foreach ($evidence['messages'] ?? [] as $i => $line) {
            if (($line['authorId'] ?? null) === $userId) {
                $evidence['messages'][$i] = [...$line, 'authorId' => $label, 'from' => $nobody];
            }
        }

        return $evidence;
    }

    /**
     * Erases what the person with this label wrote or said about themselves. Everyone else's words stay.
     *
     * @param  array<string, mixed>  $evidence
     * @return array<string, mixed>
     */
    public static function withoutWords(array $evidence, string $label): array
    {
        if (($evidence['authorId'] ?? null) === $label) {
            // A list of what may stay, so that a field added later is erased too. Without `media` the file goes as well.
            $evidence = [
                ...array_intersect_key($evidence, array_flip(['authorId', 'name', 'organizer', 'members', 'sentAt', 'groupBy', 'messages'])),
                // Another person's words: the group's name, unless they wrote that too.
                ...array_intersect_key($evidence, array_flip(isset($evidence['groupBy']) ? ['groupName'] : [])),
                'erased' => true,
            ];
        }
        if (($evidence['groupBy'] ?? null) === $label) {
            unset($evidence['groupName']);
            $evidence['erased'] = true;
        }
        foreach ($evidence['messages'] ?? [] as $i => $line) {
            if (($line['authorId'] ?? null) === $label) {
                unset($line['media']);
                $evidence['messages'][$i] = [...$line, 'text' => '', 'erased' => true];
            }
        }

        return $evidence;
    }

    /** @return array<string, mixed> */
    private static function person(User $user, string $reason): array
    {
        $shown = PublicUserView::of($user);

        return [
            'authorId' => $user->id, 'name' => $shown['displayName'], 'about' => $shown['bio'], 'city' => $shown['homeCity'], 'country' => $shown['homeCountry'],
            'verification' => $shown['verification'], ...self::age($user, $reason),
        ];
    }

    /** @return array<string, mixed> */
    private static function group(Group $group): array
    {
        return [
            // Nobody records who wrote the name, so it counts as the organizer's.
            'authorId' => $group->organizer_id, 'groupBy' => $group->organizer_id, 'groupName' => $group->name,
            'concert' => ConcertView::name($group->concert),
            'organizer' => (string) User::query()->find($group->organizer_id)?->display_name,
            'members' => $group->memberships()->where('status', 'member')->count(),
        ];
    }

    /** @return array<string, mixed> */
    private static function message(Message $message, User $reporter, string $reason): array
    {
        $inGroup = fn () => Message::query()->with('sender')->where('group_id', $message->group_id)->whereKeyNot($message->id);
        $before = $inGroup()->whereRaw('(sent_at, id) < (?, ?)', [Iso::instant($message->sent_at), $message->id])
            ->orderByDesc('sent_at')->orderByDesc('id')->limit(self::MESSAGES_AROUND)->get()->reverse();
        $after = $inGroup()->whereRaw('(sent_at, id) > (?, ?)', [Iso::instant($message->sent_at), $message->id])
            ->orderBy('sent_at')->orderBy('id')->limit(self::MESSAGES_AROUND)->get()
            // Someone who left the group must not hand over what was said after they left.
            ->filter(fn (Message $m): bool => Reporting::couldRead($m, $reporter->id));

        // Only the kind. The file of the reported message is in reports.media_path, and the others are nobody's business.
        $media = fn (Message $m): array => $m->media_kind === null ? [] : ['media' => $m->media_kind];
        $line = fn (Message $m): array => [
            'authorId' => $m->sender_id, 'from' => (string) $m->sender->display_name, 'text' => $m->text, 'at' => Iso::instant($m->sent_at),
            'reported' => $m->id === $message->id, 'byReporter' => $m->sender_id === $reporter->id, ...$media($m),
        ];
        $author = $message->sender;
        $group = Group::query()->findOrFail($message->group_id);

        return [
            'authorId' => $author->id, 'name' => (string) $author->display_name, 'text' => $message->text,
            'sentAt' => Iso::instant($message->sent_at),
            'groupBy' => $group->organizer_id, 'groupName' => $group->name,
            'messages' => Collection::make([...$before, $message, ...$after])->map($line)->values()->all(),
            ...$media($message), ...self::age($author, $reason),
        ];
    }

    /** @return array<string, mixed> */
    private static function concert(Concert $concert): array
    {
        $venue = $concert->venue;

        return [
            // The fan who added it, or null for a concert from Fanvoy itself.
            'authorId' => $concert->added_by,
            'concert' => ConcertView::name($concert), 'venue' => $venue->name, 'city' => $venue->city, 'country' => $venue->country,
            'startsAt' => $concert->starts_at->copy()->setTimezone($venue->time_zone)->format('Y-m-d H:i'), 'link' => $concert->official_url,
        ];
    }

    /**
     * Never the birth date, and the age only where the report is about the age.
     *
     * @return array{age?: int}
     */
    private static function age(User $user, string $reason): array
    {
        return $reason === 'underage' && $user->birth_date !== null ? ['age' => (int) $user->birth_date->diffInYears(now(), true)] : [];
    }
}
