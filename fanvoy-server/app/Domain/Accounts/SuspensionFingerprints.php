<?php

declare(strict_types=1);

namespace App\Domain\Accounts;

use App\Domain\Safety\KeptBlocks;
use App\Models\User;
use App\Support\Iso;
use App\Support\ServiceError;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use SensitiveParameter;

/**
 * Recognizes someone who deletes the account and signs up again, so that this ends neither a suspension nor a block, and
 * does not escape a report that nobody has read yet. Only one-way fingerprints of the address and of the ids at Google and
 * Apple are stored, and only for people who were suspended, blocked by someone or had open reports at that moment.
 *
 * With `suspended_at` they stay until a moderator lifts the suspension. Without it they are erased
 * `safety.keep_deleted_identity_days` after the deletion.
 */
final class SuspensionFingerprints
{
    private const string TABLE = 'suspension_fingerprints';

    private const int SHORTEST_KEY = 32;

    /**
     * Call inside the transaction that deletes the account, with its row locked and before it is gone.
     *
     * @param  string  $label  the made-up name that replaces the person
     * @param  bool  $reported  whether open reports are waiting
     */
    public static function remember(User $user, string $label, bool $reported): void
    {
        $blocked = KeptBlocks::keep($user->id, $label);
        $labels = [];
        if ($blocked || $reported || $user->suspended_at !== null) {
            $labels[] = ['person' => $label, 'deleted_at' => Iso::instant(now()), 'suspended_at' => $user->suspended_at === null ? null : Iso::instant($user->suspended_at)];
        }
        // An earlier account of the same person may still wait for a decision. Sign-ins they added since then belong to it too.
        foreach (DB::table(self::TABLE)->where('returned_as', $user->id)->groupBy('person')->selectRaw('person, min(deleted_at) as deleted_at, min(suspended_at) as suspended_at')->get() as $earlier) {
            $labels[] = (array) $earlier;
        }
        if ($labels === []) {
            return;
        }
        $fingerprints = self::of(['email' => $user->email, 'google' => $user->google_id, 'apple' => $user->apple_id]);
        foreach ($labels as $row) {
            DB::table(self::TABLE)->insertOrIgnore(array_map(fn (string $f): array => ['fingerprint' => $f, ...$row], $fingerprints));
        }
    }

    /**
     * Call after the new row, or the new sign-in of an existing one, is written and in the same transaction. A sign-up at the
     * moment of the deletion waits for the unique address or id, and only then can it see the fingerprint. Checked before, it
     * would slip through. Refuses someone suspended, and brings back the blocks against everyone else.
     *
     * @param  array<'email'|'google'|'apple', ?string>  $identities
     */
    public static function meet(User $user, #[SensitiveParameter] array $identities): void
    {
        $matches = self::refuse($identities);
        if ($matches === []) {
            return;
        }
        DB::table(self::TABLE)->whereIn('fingerprint', $matches)->whereNull('returned_as')->update(['returned_as' => $user->id]);
        KeptBlocks::restore($user->id);
    }

    /**
     * @param  array<'email'|'google'|'apple', ?string>  $identities
     * @return array<string> fingerprints of these that belong to someone who is not suspended
     */
    public static function refuse(#[SensitiveParameter] array $identities): array
    {
        // A server that never needed the secret works without it. One that did must not quietly let everyone back in.
        if (! DB::table(self::TABLE)->exists()) {
            return [];
        }
        // Locked: a moderator who suspends this person right now is either seen here, or finds the new account afterwards.
        $rows = self::alive()->whereIn('fingerprint', self::of($identities))->orderBy('fingerprint')->orderBy('person')->lockForUpdate()->get();
        if ($rows->contains(fn ($row): bool => $row->suspended_at !== null)) {
            throw new ServiceError('account_suspended');
        }

        return $rows->pluck('fingerprint')->unique()->values()->all();
    }

    /**
     * One row per suspended person without an account: `person`, `suspended_at`, and `labels`, all made-up names of their
     * accounts with commas between. Accounts that share a sign-in are one person.
     */
    public static function people(): LengthAwarePaginator
    {
        return self::withoutAccount()->orderByDesc('suspended_at')->orderBy('person')->paginate(20, pageName: 'deleted')->withQueryString();
    }

    /** Whether this deleted person is suspended and has no new account. With one, the suspension is lifted there. */
    public static function has(string $label): bool
    {
        return self::withoutAccount()->whereRaw("? = any(string_to_array(labels, ','))", [$label])->exists();
    }

    public static function isSuspended(string $label): bool
    {
        return DB::table(self::TABLE)->where('person', $label)->whereNotNull('suspended_at')->exists();
    }

    /** Whether suspending this deleted person would still change anything. */
    public static function canSuspend(string $label): bool
    {
        return self::alive()->where('person', $label)->whereNull('suspended_at')->exists()
            || self::returned($label)->contains(fn (User $u): bool => $u->suspended_at === null);
    }

    public static function suspend(string $label): void
    {
        self::alive()->where('person', $label)->whereNull('suspended_at')->update(['suspended_at' => Iso::instant(now())]);
    }

    /** @return Collection<int, User> accounts this deleted person made afterwards */
    public static function returned(string $label): Collection
    {
        return User::query()->whereIn('id', DB::table(self::TABLE)->where('person', $label)->whereNotNull('returned_as')->select('returned_as'))
            ->orderBy('id')->get();
    }

    /** @return array<string> the made-up names of this person's earlier accounts */
    public static function labelsOf(string $userId): array
    {
        return DB::table(self::TABLE)->where('returned_as', $userId)->distinct()->orderBy('person')->pluck('person')->all();
    }

    /**
     * Ends the suspension, also under the names of other accounts that share a sign-in: any of them would refuse the person
     * again. When others blocked this person, the fingerprints stay for the usual time, counted from now, so that
     * the blocks come back with a new account.
     *
     * @return bool whether there was a suspension
     */
    public static function forget(string $label): bool
    {
        $lifted = 0;
        foreach (DB::select(self::shared('person = ?').' select distinct person from shared order by person', [$label]) as $one) {
            $rows = DB::table(self::TABLE)->where('person', $one->person)->whereNotNull('suspended_at');
            $lifted += DB::table('kept_blocks')->where('person', $one->person)->exists()
                ? $rows->update(['suspended_at' => null, 'deleted_at' => Iso::instant(now())])
                : $rows->delete();
        }

        return $lifted > 0;
    }

    /** Erases what is due. Safe to run again, and picks up what was missed while the server was off. */
    public static function erase(): void
    {
        DB::transaction(function (): void {
            DB::table(self::TABLE)->whereNull('suspended_at')->where('deleted_at', '<=', self::oldest())->delete();
            KeptBlocks::erase();
        });
    }

    /** Leaves out what is due but not erased yet, so that a stopped scheduler does not make them count longer. */
    private static function alive(): Builder
    {
        return DB::table(self::TABLE)->where(fn (Builder $q) => $q->whereNotNull('suspended_at')->orWhere('deleted_at', '>', self::oldest()));
    }

    private static function withoutAccount(): Builder
    {
        $shared = self::shared('suspended_at is not null');

        // The first of all names that belong together tells which rows are one person.
        return DB::query()->fromRaw(<<<SQL
            ({$shared}, people as (
                select s.root, min(s.person) as first, bool_or(u.suspended_at is not null) as has_account
                from shared s join suspension_fingerprints f on f.person = s.person left join users u on u.id = f.returned_as
                group by s.root
            )
            select min(p.root) as person, string_agg(distinct p.root, ',' order by p.root) as labels, min(f.suspended_at) as suspended_at
            from people p join suspension_fingerprints f on f.person = p.root and f.suspended_at is not null
            where not coalesce(p.has_account, false) group by p.first) as people
            SQL);
    }

    /** For names (`root`) that meet this condition: every name (`person`) they lead to over sign-ins they share. */
    private static function shared(string $condition): string
    {
        return <<<SQL
            with recursive shared(root, person) as (
                select distinct person, person from suspension_fingerprints where {$condition}
                union
                select s.root, b.person from shared s
                join suspension_fingerprints a on a.person = s.person join suspension_fingerprints b on b.fingerprint = a.fingerprint
            )
            SQL;
    }

    private static function oldest(): string
    {
        return Iso::instant(now()->subDays((int) config('fanvoy.safety.keep_deleted_identity_days')));
    }

    /** Without it {@see of()} throws. */
    public static function hasKey(): bool
    {
        return strlen((string) config('fanvoy.safety.suspension_key')) >= self::SHORTEST_KEY;
    }

    /**
     * @param  array<string, ?string>  $identities
     * @param  string  $purpose  other fingerprints for another purpose
     * @return array<string>
     */
    public static function of(#[SensitiveParameter] array $identities, string $purpose = ''): array
    {
        $key = (string) config('fanvoy.safety.suspension_key');
        if (! self::hasKey()) {
            throw new RuntimeException('SUSPENSION_KEY in .env is missing or shorter than '.self::SHORTEST_KEY.' characters.');
        }
        $fingerprints = [];
        foreach (array_filter($identities, fn (?string $value): bool => $value !== null) as $kind => $value) {
            $fingerprints[] = hash_hmac('sha256', ($purpose === '' ? '' : "{$purpose}:").$kind.':'.($kind === 'email' ? EmailCodes::normalize($value) : $value), $key);
        }

        return $fingerprints;
    }
}
