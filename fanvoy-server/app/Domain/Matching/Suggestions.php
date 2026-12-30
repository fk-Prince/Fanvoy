<?php

declare(strict_types=1);

namespace App\Domain\Matching;

use App\Domain\Concerts\Standing;
use App\Domain\Groups\AgeFit;
use App\Domain\Groups\GroupAccess;
use App\Domain\Groups\GroupRules;
use App\Domain\Safety\Blocks;
use App\Models\Artist;
use App\Models\Concert;
use App\Models\Group;
use App\Models\Membership;
use App\Models\Plan;
use App\Models\User;
use App\Support\Iso;
use App\Support\ServiceError;
use App\Views\GroupView;
use Illuminate\Contracts\Database\Query\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Groups of a concert that fit someone. The exact score stays here: it depends on what members keep to themselves, such as
 * their budget. The answer has steps of ten, and the order within a step says nothing about the score either. The database
 * leaves out what cannot be suggested, and only so many groups are read and compared, in a fixed number of queries.
 */
final readonly class Suggestions
{
    /** Nobody reads further, and every group in the answer carries its members' profiles. */
    public const int MOST = 50;

    /** @return list<array<string, mixed>> `MatchSuggestion[]`, best first */
    public function for(User $viewer, string $concertId): array
    {
        $concert = Str::isUuid($concertId) ? Concert::query()->find($concertId) : null;
        if ($concert === null) {
            throw new ServiceError('not_found');
        }
        if (Standing::closedReason($concert) !== null) {
            throw new ServiceError('concert_closed');
        }
        $plan = Plan::query()->where('concert_id', $concert->id)->where('user_id', $viewer->id)->where('status', 'active')->first();
        if ($plan === null) {
            throw new ServiceError('plan_required');
        }

        $groups = $this->groups($viewer, $plan);
        $candidates = $this->candidates($viewer, $plan, $groups);
        $favorites = $this->favorites($viewer, $candidates);

        $ranked = (new Matcher(config('fanvoy.matching'), config('fanvoy.groups.maximum_members')))->rank(
            // Their own answers, whatever they show to others: only they see this list.
            self::person($viewer, $plan, $favorites[$viewer->id] ?? []),
            array_map(fn (array $c): Candidate => new Candidate(
                $c['group']->id, $c['group']->concert_id, $c['group']->status, $c['group']->maximum_members, (int) $c['group']->created_at->getTimestampMs(),
                array_map(fn (Plan $p): Person => self::shown($p->user, $p, $favorites[$p->user_id] ?? []), $c['plans']),
            ), $candidates),
            new Context($concert->id, Iso::date(now()->utc()), Blocks::idsFor($viewer->id), [], $this->artists($favorites)),
        );

        $best = array_slice($this->inSteps($ranked, array_column($candidates, 'spots', 'id'), $groups), 0, self::MOST);
        $chosen = new Collection(array_map(fn (Ranked $r): Group => $groups[$r->groupId]->setRelation('concert', $concert), $best));

        return array_map(fn (Ranked $r, array $view): array => [
            'group' => $view, 'score' => self::step($r), 'isClose' => $r->isClose, 'reasons' => $r->reasons,
        ], $best, GroupView::many($chosen, $viewer->id));
    }

    /** Down, so that 100 stays a perfect match and `isClose`, from 40, tells nothing more than the step. */
    private static function step(Ranked $ranked): int
    {
        return intdiv($ranked->score, 10) * 10;
    }

    /**
     * Within a step only what everyone can see decides: fewest free places, then the oldest group, then the id.
     *
     * @param  list<Ranked>  $ranked
     * @param  array<string, int>  $spots
     * @param  Collection<string, Group>  $groups
     * @return list<Ranked>
     */
    private function inSteps(array $ranked, array $spots, Collection $groups): array
    {
        usort($ranked, fn (Ranked $a, Ranked $b): int => self::step($b) <=> self::step($a)
            ?: $spots[$a->groupId] <=> $spots[$b->groupId] ?: $groups[$a->groupId]->created_at <=> $groups[$b->groupId]->created_at ?: strcmp($a->groupId, $b->groupId));

        return $ranked;
    }

    /**
     * Groups this person could ask to join. Of more than can be compared, everyone gets another choice every day, so that no
     * group is always left out, and looking again on the same day does not show others.
     *
     * @return Collection<string, Group>
     */
    private function groups(User $viewer, Plan $plan): Collection
    {
        $members = fn (): Builder => DB::table('memberships as m')->whereColumn('m.group_id', 'groups.id')->where('m.status', 'member');
        $query = Group::query()->where('concert_id', $plan->concert_id)->whereIn('status', ['forming', 'open'])
            ->whereNotIn('id', self::closedTo($viewer, $plan->concert_id))
            // The stored status can lag behind.
            ->where('maximum_members', '>', $members()->selectRaw('count(*)'))
            // Only the organizer can let someone in.
            ->whereNotExists(DB::table('users')->whereColumn('users.id', 'groups.organizer_id')->whereNotNull('users.suspended_at'));
        if (self::needsRoommate($plan)) {
            // Whether the two really fit is for the Matcher to say.
            $query->whereExists($members()->join('plans as p', 'p.user_id', '=', 'm.user_id')
                ->where('p.concert_id', $plan->concert_id)->where('p.status', 'active')
                ->whereJsonContains('p.needs', 'room')->where('p.room_type', '<>', 'own_room'));
        }

        return GroupAccess::onlyVisible($query, $viewer->id)
            ->orderByRaw('md5(groups.id::text || ?)', [$viewer->id.Iso::date(now()->utc())])->limit(config('fanvoy.matching.compared_groups'))->get()->keyBy('id');
    }

    private static function needsRoommate(Plan $plan): bool
    {
        return in_array('room', $plan->needs, true) && $plan->room_type !== null && $plan->room_type !== 'own_room';
    }

    /** @return list<string> groups this person is in, or was ever removed from, even when they left or asked again since */
    private static function closedTo(User $viewer, string $concertId): array
    {
        return Membership::query()->where('user_id', $viewer->id)->where('concert_id', $concertId)->get()
            ->filter(fn (Membership $m): bool => $m->status === 'member' || GroupRules::wasRemoved($m))->pluck('group_id')->values()->all();
    }

    /**
     * The plans of the members who take part in the matching. Members without an active plan, or suspended, still use a place.
     *
     * @param  Collection<string, Group>  $groups
     * @return list<array{id: string, group: Group, spots: int, plans: list<Plan>}>
     */
    private function candidates(User $viewer, Plan $plan, Collection $groups): array
    {
        $members = [];
        foreach (DB::table('memberships')->whereIn('group_id', $groups->modelKeys())->where('status', 'member')->get(['group_id', 'user_id']) as $row) {
            $members[$row->group_id][] = $row->user_id;
        }
        $ids = array_merge(...array_values($members));
        $users = User::query()->whereIn('id', $ids)->get()->keyBy('id')->all();
        $plans = Plan::query()->where('concert_id', $plan->concert_id)->where('status', 'active')->whereIn('user_id', $ids)->get()->keyBy('user_id')->all();

        $found = [];
        foreach ($groups as $group) {
            $inGroup = $members[$group->id] ?? [];
            $active = [];
            foreach ($inGroup as $id) {
                // Someone may delete their account between two of these queries.
                if (! isset($plans[$id], $users[$id])) {
                    continue;
                }
                $theirs = $plans[$id]->setRelation('user', $users[$id]);
                if ($users[$id]->suspended_at === null) {
                    $active[] = $theirs;
                } elseif (! AgeFit::between($viewer, $plan, $users[$id], $theirs)) {
                    // Only possible while waiting for an answer: asking again would be refused.
                    continue 2;
                }
            }
            // Someone may join between two of these queries.
            if (count($inGroup) < $group->maximum_members) {
                $found[] = ['id' => $group->id, 'group' => $group, 'spots' => $group->maximum_members - count($inGroup), 'plans' => $active];
            }
        }

        return $found;
    }

    /**
     * @param  list<array{plans: list<Plan>}>  $candidates
     * @return array<string, list<string>> artist ids by person, in each person's own order
     */
    private function favorites(User $viewer, array $candidates): array
    {
        $ids = [$viewer->id];
        foreach ($candidates as $candidate) {
            foreach ($candidate['plans'] as $plan) {
                $ids[] = $plan->user_id;
            }
        }
        $byPerson = [];
        foreach (DB::table('favorite_artists')->whereIn('user_id', $ids)->orderBy('position')->orderBy('artist_id')->get(['user_id', 'artist_id']) as $row) {
            $byPerson[$row->user_id][] = $row->artist_id;
        }

        return $byPerson;
    }

    /**
     * @param  array<string, list<string>>  $favorites
     * @return array<string, array{name: string, genres: list<string>}>
     */
    private function artists(array $favorites): array
    {
        return Artist::query()->whereIn('id', array_unique(array_merge(...array_values($favorites))))->get()
            ->mapWithKeys(fn (Artist $a): array => [$a->id => ['name' => $a->name, 'genres' => $a->genres]])->all();
    }

    /**
     * Someone else, as far as they let others know. What they hide counts as not answered: a reason would name it, and
     * even without a reason the score would give it away to someone who changes their own answers and looks again.
     * Where they travel from counts only when it is the home city or country on their profile. Anything else is known to
     * nobody but them, and trying one city after the other would find it.
     *
     * @param  list<string>  $favoriteArtistIds
     */
    private static function shown(User $user, Plan $plan, array $favoriteArtistIds): Person
    {
        $showsCity = $user->setting('privacy', 'showHomeCity');
        $isFromHome = $showsCity && Matcher::cityKey($plan->origin_city) === Matcher::cityKey($user->home_city);
        $isFromHomeCountry = $showsCity && $plan->origin_country === $user->home_country;

        return self::person(
            $user, $plan, $user->setting('privacy', 'showFavoriteArtists') ? $favoriteArtistIds : [],
            $isFromHome ? $plan->origin_city : '', $isFromHomeCountry ? $plan->origin_country : null,
        );
    }

    /** @param  list<string>  $favoriteArtistIds */
    private static function person(User $user, Plan $plan, array $favoriteArtistIds, ?string $city = null, ?string $country = null): Person
    {
        return new Person(
            id: $user->id,
            birthDate: Iso::date($user->birth_date),
            gender: $user->gender,
            style: $user->style,
            languages: $user->languages,
            favoriteArtistIds: $favoriteArtistIds,
            originCity: $city ?? $plan->origin_city,
            originCountry: $city === null ? $plan->origin_country : $country,
            ticketSection: $plan->ticket_section,
            budgetMinor: $plan->budget_minor,
            budgetCurrency: $plan->budget_currency,
            needs: $plan->needs,
            roomType: $plan->room_type,
            roomGender: $plan->room_gender,
            ageMin: $plan->age_min,
            ageMax: $plan->age_max,
        );
    }
}
