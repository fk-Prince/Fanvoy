<?php

declare(strict_types=1);

namespace App\Domain\Push;

use App\Models\Membership;
use App\Models\Message;
use App\Models\PushToken;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Bus;

/**
 * Sends one notification to at most one batch of phones and queues itself for the next batch, so that trying again
 * after a failure never repeats a batch that already went out.
 */
final class SendPush implements ShouldQueue
{
    use Queueable;

    private const int RECEIPT_MINUTES = 15;

    public int $tries = 4;

    public int $timeout = 40;

    /** @var array<int> seconds */
    public array $backoff = [30, 120, 600];

    /**
     * @param  string  $subjectId  the group, the message or the concert, depending on the kind
     * @param  ?string  $personId  the person who asked to join
     * @param  ?string  $after  the last push token row of the batch before
     */
    public function __construct(
        public readonly Kind $kind,
        public readonly string $subjectId,
        public readonly ?string $personId = null,
        public readonly ?string $after = null,
    ) {}

    public function handle(): void
    {
        if (! config('fanvoy.push.enabled')) {
            return;
        }
        $rows = PushToken::query()->whereIn('user_id', Audience::of($this->kind, $this->subjectId, $this->personId)->select('id'))
            ->when($this->after, fn ($q, $id) => $q->where('id', '>', $id))->orderBy('id')->limit(Expo::BATCH)->get();
        $this->send($this->kind === Kind::Message ? $this->notNudgedYet($rows) : $rows);
        if ($rows->count() === Expo::BATCH) {
            Bus::dispatch(new self($this->kind, $this->subjectId, $this->personId, $rows->last()->id));
        }
    }

    /** @param  Collection<int, PushToken>  $rows */
    private function send(Collection $rows): void
    {
        if ($rows->isEmpty()) {
            return;
        }
        $groups = $this->groupPerPerson($rows);
        $tickets = Expo::post('send', $rows->map(fn (PushToken $row): array => [
            'to' => $row->token,
            'title' => __('push.title'),
            'body' => __("push.{$this->kind->value}"),
            'sound' => 'default',
            'data' => [
                'type' => $this->kind->value, 'groupId' => $groups[$row->user_id] ?? null,
                ...($this->kind === Kind::ConcertChanged ? ['concertId' => $this->subjectId] : []),
            ],
        ])->values()->all());

        $sent = [];
        foreach ($rows->values() as $i => $row) {
            $phone = ['id' => $row->id, 'at' => (string) $row->getRawOriginal('updated_at')];
            // The phones have it now. From here on an error is only reported: trying again would make them ring twice.
            rescue(fn () => Expo::settle($tickets[$i] ?? null, $phone));
            if (is_string($tickets[$i]['id'] ?? null)) {
                $sent[$tickets[$i]['id']] = $phone;
            }
        }
        if ($sent !== []) {
            // Apple and Google mostly report a removed app here, not in the first answer.
            rescue(fn () => Bus::dispatch((new CheckReceipts($sent))->delay(now()->addMinutes(self::RECEIPT_MINUTES))));
        }
    }

    /**
     * @param  Collection<int, PushToken>  $rows
     * @return array<string, string> person to the group that the app opens
     */
    private function groupPerPerson(Collection $rows): array
    {
        $people = $rows->pluck('user_id')->unique()->values();
        if ($this->kind === Kind::ConcertChanged) {
            return Membership::query()->where('concert_id', $this->subjectId)->where('status', 'member')
                ->whereIn('user_id', $people)->pluck('group_id', 'user_id')->all();
        }
        $groupId = $this->kind === Kind::Message ? (string) Message::query()->whereKey($this->subjectId)->value('group_id') : $this->subjectId;

        return $people->mapWithKeys(fn (string $id): array => [$id => $groupId])->all();
    }

    /**
     * @param  Collection<int, PushToken>  $rows
     * @return Collection<int, PushToken>
     */
    private function notNudgedYet(Collection $rows): Collection
    {
        $groupId = (string) Message::query()->whereKey($this->subjectId)->value('group_id');
        $free = $rows->pluck('user_id')->unique()->filter(fn (string $id): bool => MessageNudge::claim($groupId, $id, $this->subjectId))->all();

        return $rows->whereIn('user_id', $free);
    }
}
