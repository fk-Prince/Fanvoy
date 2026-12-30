import { GROUP_RULES, MATCHING } from '@/config/matching';

import {
  CONCERT_STYLES, type Artist, type Block, type Group, type MatchFactor, type MatchReason, type Money, type Plan, type Settings, type User,
} from './models';
import { convert } from './money';
import { ageOn } from './time';

/**
 * Matching is a fixed set of rules: the same people always give the same result, in any input order.
 * Groups that must not be suggested are removed first; the rest get 0 to 100 points and sentences-to-be ("reasons").
 */

export type MatchPerson = { user: User; plan: Plan };
export type MatchCandidate = { group: Group; members: MatchPerson[] };
export type MatchContext = {
  concertId: string;
  /** Calendar date used for ages, `YYYY-MM-DD`. */
  today: string;
  blocks: Block[];
  /** Groups the viewer was removed from. */
  removedGroupIds: string[];
  artists: Artist[];
};
export type RankedGroup = { groupId: string; score: number; isClose: boolean; reasons: MatchReason[] };

const FACTORS = ['travel', 'budget', 'section', 'music', 'style', 'language'] as const satisfies readonly MatchFactor[];
type ArtistIndex = ReadonlyMap<string, Artist>;

/** Cuts floating-point noise, so that equal groups really tie whatever order their members came in. */
const steady = (value: number) => Math.round(value * 1e9) / 1e9;

const plain = (text: string) => text.normalize('NFKC').toLowerCase().normalize('NFKC');
const cityKey = (city: string) => plain(city).trim().replace(/\s+/g, ' ');
const sectionKey = (section: string | null) => plain(section ?? '').replace(/\s+/g, '');
const shared = (mine: readonly string[], theirs: readonly string[]) => [...new Set(mine)].filter((x) => theirs.includes(x));

/**
 * Someone else, as far as they let others know. What they hide counts as not answered: a reason would name it, and even
 * the points alone would give it away to someone who changes their own answers and looks again.
 * Where they travel from counts only when it is the home city or country on their profile. Anything else is known to
 * nobody but them, and trying one city after the other would find it.
 */
export function asShown({ user, plan }: MatchPerson, { showHomeCity, showFavoriteArtists }: Settings['privacy']): MatchPerson {
  const isFromHome = showHomeCity && cityKey(plan.originCity) === cityKey(user.homeCity);
  const isFromHomeCountry = showHomeCity && plan.originCountry === user.homeCountry;
  return {
    user: showFavoriteArtists ? user : { ...user, favoriteArtistIds: [] },
    plan: { ...plan, originCity: isFromHome ? plan.originCity : '', originCountry: isFromHomeCountry ? plan.originCountry : null },
  };
}

// ---------- Who is removed ----------

const openSpots = ({ group, members }: MatchCandidate) =>
  Math.min(group.maximumMembers, GROUP_RULES.maximumMembers) - members.length;

function isBlockedPair(a: string, b: string, blocks: Block[]): boolean {
  return blocks.some((x) => (x.blockerId === a && x.blockedId === b) || (x.blockerId === b && x.blockedId === a));
}

function acceptsAge(by: MatchPerson, other: MatchPerson, today: string): boolean {
  const age = ageOn(other.user.birthDate, today);
  return age >= by.plan.ageRange.min && age <= by.plan.ageRange.max;
}

/** The room choice of someone who needs a roommate. Null for a private room, or when no room is needed. */
function sharedRoom({ plan }: MatchPerson): NonNullable<Plan['room']> | null {
  return plan.needs.includes('room') && plan.room && plan.room.type !== 'own_room' ? plan.room : null;
}

/**
 * Once private rooms are out, every bed choice fits every other: "own bed" fits a twin room, and someone fine
 * with a shared bed is fine with their own. Only the gender choice is left. A gender not given never fits `same_only`.
 */
function canShareRoom(a: MatchPerson, b: MatchPerson): boolean {
  const [mine, theirs] = [sharedRoom(a), sharedRoom(b)];
  if (!mine || !theirs) return false;
  if (mine.gender === 'any' && theirs.gender === 'any') return true;
  return a.user.gender !== null && a.user.gender === b.user.gender;
}

function isAllowed(viewer: MatchPerson, candidate: MatchCandidate, context: MatchContext): boolean {
  const { group, members } = candidate;
  if (group.concertId !== context.concertId) return false;
  if (group.status === 'full' || group.status === 'closed') return false;
  // The stored status can lag behind, so the member count decides too. An empty group has nobody to match with.
  if (members.length === 0 || openSpots(candidate) <= 0) return false;
  if (context.removedGroupIds.includes(group.id)) return false;
  if (members.some((m) => m.user.id === viewer.user.id)) return false;
  if (members.some((m) => isBlockedPair(viewer.user.id, m.user.id, context.blocks))) return false;
  if (!members.every((m) => acceptsAge(viewer, m, context.today) && acceptsAge(m, viewer, context.today))) return false;
  return !sharedRoom(viewer) || members.some((m) => canShareRoom(viewer, m));
}

// ---------- Share of the points for one member: 0 to 1, or null when either side did not answer ----------

type TravelLink = 'city' | 'country' | 'none' | 'unknown';

function travelLink(a: Plan, b: Plan): TravelLink {
  const [cityA, cityB] = [cityKey(a.originCity), cityKey(b.originCity)];
  const bothCountries = a.originCountry !== null && b.originCountry !== null;
  const sameCountry = bothCountries && a.originCountry?.toUpperCase() === b.originCountry?.toUpperCase();
  // Paris in France is not Paris in Texas.
  if (bothCountries && !sameCountry) return 'none';
  if (cityA && cityA === cityB) return 'city';
  return sameCountry ? 'country' : 'unknown';
}

function travelShare(a: MatchPerson, b: MatchPerson): number | null {
  const link = travelLink(a.plan, b.plan);
  if (link === 'unknown') return null;
  return link === 'city' ? 1 : link === 'country' ? MATCHING.partial : 0;
}

/**
 * Down to the nearest step, so that nobody can find someone's budget by trying amounts. Always in the currency the
 * person chose and before any conversion. Below the first step there is nothing to round.
 */
function budgetStep({ minor, currency }: Money): Money {
  const [first] = MATCHING.budgetSteps;
  if (minor < first) return { minor, currency };
  let scale = 1;
  while (first * scale * 10 <= minor) scale *= 10;
  return { minor: Math.max(...MATCHING.budgetSteps.map((step) => step * scale).filter((step) => step <= minor)), currency };
}

/**
 * The difference is the gap divided by the LARGER budget, so it is the same from both sides and never above 1:
 * 60 against 100 is a 40% difference either way.
 */
function budgetShare(a: Money | null, b: Money | null): number | null {
  if (!a || !b) return null;
  // Two currencies meet in US dollars, so that rounding does not depend on who is looking.
  const common = a.currency === b.currency ? a.currency : 'USD';
  const mine = convert(budgetStep(a), common);
  const theirs = convert(budgetStep(b), common);
  if (!mine || !theirs) return null;
  const larger = Math.max(mine.minor, theirs.minor);
  const difference = larger === 0 ? 0 : Math.abs(mine.minor - theirs.minor) / larger;
  const { budgetFullWithin: full, budgetZeroAt: zero } = MATCHING;
  return Math.min(1, Math.max(0, (zero - difference) / (zero - full)));
}

/**
 * One yes or no for the whole group: do at least two of three or more members have the viewer's section? If not, it counts
 * as not answered. Otherwise trying one section after the other would tell where a certain person will be.
 */
function sectionShare(viewer: MatchPerson, members: MatchPerson[]): number {
  const mine = sectionKey(viewer.plan.ticketSection);
  const alike = mine ? members.filter((m) => sectionKey(m.plan.ticketSection) === mine).length : 0;
  return members.length >= MATCHING.sectionGroupFrom && alike >= MATCHING.sectionSharedBy ? 1 : MATCHING.partial;
}

const genresOf = (ids: readonly string[], artists: ArtistIndex) => [...new Set(ids.flatMap((id) => artists.get(id)?.genres ?? []))];

const sharedArtists = (a: User, b: User) => shared(a.favoriteArtistIds, b.favoriteArtistIds);
const sharedGenres = (a: User, b: User, artists: ArtistIndex) =>
  shared(genresOf(a.favoriteArtistIds, artists), genresOf(b.favoriteArtistIds, artists));

function musicShare(a: User, b: User, artists: ArtistIndex): number | null {
  if (a.favoriteArtistIds.length === 0 || b.favoriteArtistIds.length === 0) return null;
  const inCommon = sharedArtists(a, b);
  // A shared artist already brings their genres along; those are not counted a second time.
  const covered = genresOf(inCommon, artists);
  const extraGenres = sharedGenres(a, b, artists).filter((genre) => !covered.includes(genre));
  return Math.min(1, (inCommon.length + extraGenres.length) / MATCHING.musicFullAt);
}

function styleShare(a: User['style'], b: User['style']): number | null {
  if (!a || !b) return null;
  // The list is ordered from the stage to the back of the room.
  const steps = Math.abs(CONCERT_STYLES.indexOf(a) - CONCERT_STYLES.indexOf(b));
  return steps === 0 ? 1 : steps === 1 ? MATCHING.partial : 0;
}

function languageShare(a: User, b: User): number | null {
  if (a.languages.length === 0 || b.languages.length === 0) return null;
  return shared(a.languages, b.languages).length > 0 ? 1 : 0;
}

function shareOf(factor: Exclude<MatchFactor, 'section'>, a: MatchPerson, b: MatchPerson, artists: ArtistIndex): number {
  const share = {
    travel: () => travelShare(a, b),
    budget: () => budgetShare(a.plan.budget, b.plan.budget),
    music: () => musicShare(a.user, b.user, artists),
    style: () => styleShare(a.user.style, b.user.style),
    language: () => languageShare(a.user, b.user),
  }[factor]();
  return share ?? MATCHING.partial;
}

// ---------- Reasons ----------

/** What the viewer has in common with members, most widely shared first, then in the viewer's own order. */
function mostShared(perMember: string[][], order: string[]): string[] {
  const count = (item: string) => perMember.filter((items) => items.includes(item)).length;
  return order.filter((item) => count(item) > 0).sort((a, b) => count(b) - count(a));
}

function musicReason(viewer: User, members: User[], artists: ArtistIndex): MatchReason | null {
  const artistsPerMember = members.map((m) => sharedArtists(viewer, m));
  const names = mostShared(artistsPerMember, [...new Set(viewer.favoriteArtistIds)])
    .flatMap((id) => artists.get(id)?.name ?? []).slice(0, MATCHING.musicFullAt);
  const genres = mostShared(members.map((m) => sharedGenres(viewer, m, artists)), genresOf(viewer.favoriteArtistIds, artists))
    .slice(0, MATCHING.musicFullAt);
  // Artists say more than genres, but only when they connect the viewer to at least half of the group.
  const artistsConnect = artistsPerMember.filter((ids) => ids.length > 0).length * 2 >= members.length;
  if (names.length > 0 && (artistsConnect || genres.length === 0)) return { kind: 'shared_artists', names };
  return genres.length > 0 ? { kind: 'shared_genres', genres } : null;
}

/** Only things the viewer already said about themselves. Never an amount, an age, a gender or a nationality. */
function reasonFor(factor: MatchFactor, viewer: MatchPerson, members: MatchPerson[], artists: ArtistIndex): MatchReason | null {
  const { plan, user } = viewer;
  switch (factor) {
    case 'travel': {
      const links = members.map((m) => travelLink(plan, m.plan));
      // With people from several cities, the country they all travel from is the more accurate sentence.
      const onlyCountryFitsAll = links.includes('country') && links.every((link) => link === 'city' || link === 'country');
      return onlyCountryFitsAll && plan.originCountry
        ? { kind: 'same_country', country: plan.originCountry }
        : { kind: 'same_city', city: plan.originCity };
    }
    case 'budget':
      return { kind: 'similar_budget' };
    case 'section':
      return plan.ticketSection ? { kind: 'same_section', section: plan.ticketSection } : null;
    case 'music':
      return musicReason(user, members.map((m) => m.user), artists);
    case 'style':
      return user.style ? { kind: 'same_style', style: user.style } : null;
    case 'language': {
      const [language] = mostShared(members.map((m) => shared(user.languages, m.user.languages)), [...new Set(user.languages)]);
      return language ? { kind: 'shared_language', language } : null;
    }
  }
}

// ---------- Ranking ----------

function evaluate(viewer: MatchPerson, candidate: MatchCandidate, artists: ArtistIndex) {
  const { group, members } = candidate;
  const factors = FACTORS.map((factor) => {
    const share = factor === 'section'
      ? sectionShare(viewer, members)
      : steady(members.reduce((sum, member) => sum + shareOf(factor, viewer, member, artists), 0) / members.length);
    return { factor, share, points: share * MATCHING.weights[factor] };
  });
  const exact = steady(factors.reduce((sum, f) => sum + f.points, 0));
  const reasons = factors
    .filter((f) => f.share >= MATCHING.reasonMinimumShare)
    // Array sort is stable, so equal points keep the order of FACTORS.
    .sort((a, b) => b.points - a.points)
    .flatMap((f) => reasonFor(f.factor, viewer, members, artists) ?? [])
    .slice(0, MATCHING.maximumReasons);
  return {
    exact,
    spots: openSpots(candidate),
    created: Date.parse(group.createdAt),
    result: {
      groupId: group.id, score: Math.round(exact), isClose: exact >= MATCHING.closeMatchMinimum, reasons,
    } satisfies RankedGroup,
  };
}

/** Best first. Ties: fewest open spots, then the oldest group, then the id. */
export function rankGroups(viewer: MatchPerson, candidates: MatchCandidate[], context: MatchContext): RankedGroup[] {
  const artists: ArtistIndex = new Map(context.artists.map((artist) => [artist.id, artist]));
  return candidates
    .filter((candidate) => isAllowed(viewer, candidate, context))
    .map((candidate) => evaluate(viewer, candidate, artists))
    .sort((a, b) =>
      b.exact - a.exact || a.spots - b.spots || a.created - b.created
      || (a.result.groupId < b.result.groupId ? -1 : a.result.groupId > b.result.groupId ? 1 : 0))
    .map((entry) => entry.result);
}
