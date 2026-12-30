import { GROUP_RULES } from '@/config/matching';
import { widenToSteps } from '@/domain/ageLimits';
import type { Concert, Group, Membership, Money, Plan, User } from '@/domain/models';
import { convert, minorDigits } from '@/domain/money';
import { addDays, dateInZone, zonedToUtc } from '@/domain/time';

import type { Database } from './db';
import { BIOS, PEOPLE } from './seed/people';
import { ARTISTS, SHOWS, VENUES } from './seed/shows';
import { BLOCKS, GROUPS, MEETING_POINTS, MESSAGES, OTHER_MEMBERSHIPS, SOLO_TRIPS, type Trip } from './seed/trips';

const pad = (n: number) => String(n).padStart(2, '0');
const ids = (kind: string) => (n: number) => `${kind}-${pad(n)}`;
const artistId = ids('artist');
const venueId = ids('venue');
const concertId = ids('concert');
const userId = ids('user');
const groupId = ids('group');
const messageId = ids('message');

const hourAfter = (at: string) => new Date(Date.parse(at) + 3_600_000).toISOString();

/** Countries whose currency is not in the app fall back to US dollars. */
const CURRENCY: Record<string, string> = {
  PH: 'PHP', SG: 'SGD', KR: 'KRW', JP: 'JPY', IN: 'INR', AU: 'AUD', GB: 'GBP', DE: 'EUR', FR: 'EUR', IE: 'EUR', GR: 'EUR',
  MX: 'MXN', KW: 'KWD', CA: 'CAD', BR: 'BRL', ZA: 'ZAR', EG: 'EGP',
};

/** A sum a person would type: two significant digits in their own currency. */
function budget(usd: number | null, country: string | null): Money | null {
  if (usd === null) return null;
  const currency = CURRENCY[country ?? ''] ?? 'USD';
  const exact = convert({ minor: usd * 100, currency: 'USD' }, currency);
  if (!exact) return { minor: usd * 100, currency: 'USD' };
  const unit = 10 ** minorDigits(currency);
  return { minor: Number((exact.minor / unit).toPrecision(2)) * unit, currency };
}

/** A birth date that makes someone exactly `age` on `today`. */
function birthDate(age: number, n: number, today: string): string {
  const monthDay = `${pad((n * 5) % 12 + 1)}-${pad((n * 11) % 28 + 1)}`;
  const year = Number(today.slice(0, 4)) - age - (monthDay > today.slice(5) ? 1 : 0);
  return `${year}-${monthDay}`;
}

const clock = (time: string) => ({ hour: Number(time.slice(0, 2)), minute: Number(time.slice(3)) });

function statusFor(members: number, maximum: number): Group['status'] {
  if (members >= maximum) return 'full';
  return members >= GROUP_RULES.openFrom ? 'open' : 'forming';
}

/** Invented sample data. The same `today` always gives the same result; all dates are relative to it. */
export function createSeed(today: string): Database {
  // Record times stay at least two days back, so they are in the past in every time zone.
  const past = (daysAgo: number, time = '09:00') => `${addDays(today, -daysAgo)}T${time}:00.000Z`;
  const made = (at: string, updatedAt = at) => ({ createdAt: at, updatedAt });

  const concerts = SHOWS.map((show, i): Concert => {
    const zone = VENUES[show.venue - 1]![3];
    const firstDay = addDays(today, show.inDays);
    const status = show.status ?? 'scheduled';
    return {
      id: concertId(i + 1),
      title: show.festival?.title ?? null,
      artistIds: show.artists.map(artistId),
      venueId: venueId(show.venue),
      startsAt: zonedToUtc(firstDay, clock(show.from), zone),
      endsAt: zonedToUtc(addDays(firstDay, (show.festival?.days ?? 1) - 1), clock(show.to), zone),
      status,
      kind: show.festival ? 'festival' : 'single',
      officialUrl: `https://example.com/concerts/${concertId(i + 1)}`,
      addedBy: show.addedBy ? userId(show.addedBy) : null,
      checked: !show.addedBy,
      ...made(past(120), past(status === 'scheduled' ? 120 : 4)),
    };
  });

  function plan(concert: number, trip: Trip, ages: [number, number]): Plan {
    const [n, ticketStatus, ticketSection, usd, needs, room] = trip;
    const [, , originCity, originCountry] = PEOPLE[n - 1]!;
    const { startsAt, endsAt } = concerts[concert - 1]!;
    const [, venueCity, , zone] = VENUES[SHOWS[concert - 1]!.venue - 1]!;
    const isLocal = originCity === venueCity;
    return {
      id: `plan-${pad(concert)}-${pad(n)}`, userId: userId(n), concertId: concertId(concert), status: 'active',
      ticketStatus, ticketSection, originCity, originCountry,
      arrivalDate: addDays(dateInZone(startsAt, zone), isLocal ? 0 : -1 - (n % 2)),
      departureDate: addDays(dateInZone(endsAt, zone), isLocal ? 0 : 1 + (n % 3)),
      budget: budget(usd, originCountry),
      needs: room ? [...needs, 'room'] : [...needs],
      room: room ? { ...room } : null,
      ageRange: { min: ages[0], max: ages[1] },
      ...made(past(35)),
    };
  }

  function membership(group: number, n: number, note: string, history: Membership['history']): Membership {
    const last = history[history.length - 1]!;
    return {
      id: `membership-${pad(group)}-${pad(n)}`, groupId: groupId(group), userId: userId(n),
      status: last.status as Membership['status'], note, history, ...made(history[0]!.at, last.at),
    };
  }

  /** Group 1 is the oldest. Members join one a day after that, so the order of joining is clear. */
  const foundedDaysAgo = (group: number) => 30 - group;

  return {
    version: 1,
    seededOn: today,
    accountUserId: null,
    artists: ARTISTS.map(([name, genres], i) => ({ id: artistId(i + 1), name, genres: [...genres], ...made(past(150)) })),
    venues: VENUES.map(([name, city, country, timeZone, latitude, longitude], i) => ({
      id: venueId(i + 1), name, city, country, timeZone, latitude, longitude, ...made(past(150)),
    })),
    concerts,
    users: PEOPLE.map(([displayName, age, homeCity, homeCountry, languages, style, artists, gender, verification], i): User => ({
      id: userId(i + 1), displayName, birthDate: birthDate(age, i + 1, today), homeCity, homeCountry,
      languages: [...languages], photoUri: null, bio: BIOS[i + 1] ?? '', style,
      favoriteArtistIds: artists.map(artistId), gender, verification: verification ?? 'none',
      ...made(past(40 + i)),
    })),
    plans: [
      ...GROUPS.flatMap((g) => g.members.map((trip) => plan(g.concert, trip, g.ages))),
      ...SOLO_TRIPS.map(([concert, ...trip]) => {
        const age = PEOPLE[trip[0] - 1]![1];
        const { min, max } = widenToSteps({ min: age - 12, max: age + 20 });
        return plan(concert, trip, [min, max]);
      }),
    ],
    groups: GROUPS.map((g, i): Group => ({
      id: groupId(i + 1), concertId: concertId(g.concert), name: g.name, organizerId: userId(g.members[0]![0]),
      maximumMembers: g.max, status: statusFor(g.members.length, g.max), ...made(past(foundedDaysAgo(i + 1))),
    })),
    memberships: [
      ...GROUPS.flatMap((g, i) => g.members.map(([n], order) => {
        const day = foundedDaysAgo(i + 1) - order;
        return membership(i + 1, n, '', order === 0
          ? [{ status: 'member', at: past(day) }]
          : [{ status: 'requested', at: past(day) }, { status: 'member', at: past(day, '12:30') }]);
      })),
      ...OTHER_MEMBERSHIPS.map(([group, n, status, note]) => {
        const history = [{ status: 'requested', at: past(9) }];
        if (status === 'left') history.push({ status: 'member', at: past(9, '12:30') });
        if (status !== 'requested') history.push({ status, at: past(8) });
        return membership(group, n, note, history);
      }),
    ],
    messages: MESSAGES.map(([group, n, daysAgo, time, text, extra], i) => {
      const sentAt = past(daysAgo, time);
      const pinnedAt = extra?.pinned ? hourAfter(sentAt) : null;
      return {
        id: messageId(i + 1), groupId: groupId(group), senderId: userId(n), text, media: null, sentAt, pinnedAt, status: 'sent',
        ...made(sentAt, pinnedAt ?? sentAt),
      };
    }),
    reactions: MESSAGES.flatMap(([, , daysAgo, time, , extra], i) => (extra?.reactions ?? []).map(([n, emoji]) => ({
      messageId: messageId(i + 1), userId: userId(n), emoji, createdAt: hourAfter(past(daysAgo, time)),
    }))),
    meetingPoints: MEETING_POINTS.map(([group, minutesBefore, place, note, pinned], i) => {
      const { concert, members } = GROUPS[group - 1]!;
      const [, , , , latitude, longitude] = VENUES[SHOWS[concert - 1]!.venue - 1]!;
      return {
        id: `meeting-${pad(i + 1)}`, groupId: groupId(group), place, note, setBy: userId(members[0]![0]),
        at: new Date(Date.parse(concerts[concert - 1]!.startsAt) - minutesBefore * 60_000).toISOString(),
        pin: pinned ? { latitude, longitude } : null,
        ...made(past(4)),
      };
    }),
    blocks: BLOCKS.map(([blocker, blocked], i) => ({
      id: `block-${pad(i + 1)}`, blockerId: userId(blocker), blockedId: userId(blocked), ...made(past(7)),
    })),
    reports: [],
    lastRead: {},
    settings: {
      language: 'system', currency: 'USD',
      notifications: { requests: true, messages: true, concertChanges: true },
      privacy: { showHomeCity: true, showPhoto: true, showFavoriteArtists: true },
    },
  };
}
