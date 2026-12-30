/// <reference types="jest" />
import { convert, minorDigits } from '@/domain/money';
import { addDays, ageOn, dateInZone } from '@/domain/time';
import { databaseSchema } from '@/services/sample/db';
import { createSeed } from '@/services/sample/seed';
import { DECLINING_GROUP_ID, FEATURED_CONCERT_ID } from '@/services/sample/seed/constants';

const TODAY = '2026-12-27';
const db = createSeed(TODAY);

const find = <T extends { id: string }>(list: T[], id: string): T => {
  const item = list.find((x) => x.id === id);
  if (!item) throw new Error(`Missing ${id}`);
  return item;
};
const members = (groupId: string) => db.memberships.filter((m) => m.groupId === groupId && m.status === 'member').map((m) => m.userId);
const planOf = (userId: string, concertId: string) =>
  db.plans.find((p) => p.userId === userId && p.concertId === concertId && p.status === 'active');
const localTime = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
const unique = (values: string[]) => new Set(values).size === values.length;

describe('shape', () => {
  it('passes the database schema unchanged', () => {
    expect(databaseSchema.parse(db)).toEqual(db);
  });

  it('is deterministic and survives JSON', () => {
    expect(createSeed(TODAY)).toEqual(db);
    expect(JSON.parse(JSON.stringify(db))).toEqual(db);
  });

  it('has the expected amounts', () => {
    expect([db.artists, db.venues, db.concerts, db.users, db.groups].map((x) => x.length)).toEqual([13, 10, 21, 66, 26]);
    expect(new Set(db.venues.map((v) => v.country)).size).toBeGreaterThanOrEqual(8);
    expect(db.messages.length).toBeGreaterThan(0);
    expect(db.meetingPoints.length).toBeGreaterThan(0);
    expect(db.reactions.length).toBeGreaterThan(0);
    expect(db.messages.filter((m) => m.pinnedAt)).toHaveLength(1);
  });

  it('uses readable, unique ids and only references records that exist', () => {
    for (const list of [db.artists, db.venues, db.concerts, db.users, db.groups, db.plans, db.memberships, db.messages, db.meetingPoints, db.blocks]) {
      expect(unique(list.map((x) => x.id))).toBe(true);
    }
    expect([db.artists[0]!.id, db.venues[0]!.id, db.concerts[0]!.id, db.users[0]!.id, db.groups[0]!.id])
      .toEqual(['artist-01', 'venue-01', 'concert-01', 'user-01', 'group-01']);
    db.concerts.forEach((c) => { find(db.venues, c.venueId); c.artistIds.forEach((a) => find(db.artists, a)); });
    db.users.forEach((u) => u.favoriteArtistIds.forEach((a) => find(db.artists, a)));
    db.plans.forEach((p) => { find(db.users, p.userId); find(db.concerts, p.concertId); });
    db.groups.forEach((g) => find(db.concerts, g.concertId));
    db.memberships.forEach((m) => { find(db.users, m.userId); find(db.groups, m.groupId); });
    db.blocks.forEach((b) => { find(db.users, b.blockerId); find(db.users, b.blockedId); });
  });

  it('starts signed out, with default settings and nothing real', () => {
    expect(db.accountUserId).toBeNull();
    expect(db.settings).toEqual({
      language: 'system', currency: 'USD',
      notifications: { requests: true, messages: true, concertChanges: true },
      privacy: { showHomeCity: true, showPhoto: true, showFavoriteArtists: true },
    });
    expect(db.users.every((u) => u.photoUri === null)).toBe(true);
    expect(db.messages.every((m) => m.media === null)).toBe(true);
    expect(db.users.every((u) => u.languages.every((l) => /^[a-z]{2}$/.test(l)))).toBe(true);
    expect(db.concerts.every((c) => c.officialUrl.startsWith('https://example.com/'))).toBe(true);
  });

  it('gives each venue a zone that fits its longitude', () => {
    const noon = Date.UTC(2026, 0, 15, 12);
    for (const v of db.venues) {
      const [hour, minute] = localTime(new Date(noon).toISOString(), v.timeZone).split(':').map(Number) as [number, number];
      const offset = hour + minute / 60 - 12;
      expect(Math.abs(offset - v.longitude / 15)).toBeLessThan(2);
    }
  });
});

describe('awkward cases', () => {
  it('has cancelled, postponed and finished concerts and a festival over several days', () => {
    const statuses = db.concerts.map((c) => c.status);
    expect(statuses).toEqual(expect.arrayContaining(['scheduled', 'cancelled', 'postponed', 'finished']));
    const zone = (c: (typeof db.concerts)[number]) => find(db.venues, c.venueId).timeZone;
    const festivals = db.concerts.filter((c) => c.kind === 'festival');
    expect(festivals.some((c) => dateInZone(c.endsAt, zone(c)) >= addDays(dateInZone(c.startsAt, zone(c)), 2))).toBe(true);
    expect(festivals.every((c) => c.title)).toBe(true);
    expect(db.concerts.filter((c) => c.kind === 'single').every((c) => c.title === null)).toBe(true);
  });

  it('has forming, open and full groups, one of them with six people', () => {
    expect(new Set(db.groups.map((g) => g.status))).toEqual(new Set(['forming', 'open', 'full']));
    expect(db.groups.some((g) => g.status === 'full' && members(g.id).length === 6)).toBe(true);
  });

  it('has budgets in currencies without decimals', () => {
    const currencies = db.plans.flatMap((p) => (p.budget ? [p.budget.currency] : []));
    expect(currencies).toEqual(expect.arrayContaining(['JPY', 'KRW']));
    expect(currencies.some((c) => minorDigits(c) === 3)).toBe(true);
  });

  it('has very long names and names in several scripts', () => {
    expect(db.users.some((u) => u.displayName.length >= 55)).toBe(true);
    expect(db.concerts.some((c) => (c.title?.length ?? 0) >= 70)).toBe(true);
    expect(db.venues.some((v) => v.name.length >= 60)).toBe(true);
    const names = db.users.map((u) => u.displayName).join(' ');
    for (const script of [/\p{Script=Hangul}/u, /\p{Script=Han}/u, /\p{Script=Arabic}/u, /\p{Script=Cyrillic}/u, /\p{Script=Devanagari}/u]) {
      expect(names).toMatch(script);
    }
  });

  it('has a user with almost no answers, in a group', () => {
    const quiet = db.users.filter((u) => !u.languages.length && !u.favoriteArtistIds.length && !u.style && !u.homeCountry && !u.gender && !u.bio);
    expect(quiet.length).toBeGreaterThan(0);
    const plan = db.plans.find((p) => p.userId === quiet[0]!.id)!;
    expect([plan.budget, plan.ticketSection, plan.room]).toEqual([null, null, null]);
    expect(members(planGroup(quiet[0]!.id))).toContain(quiet[0]!.id);
  });

  it('has blocks, never inside one group', () => {
    expect(db.blocks.length).toBeGreaterThan(0);
    for (const b of db.blocks) {
      expect(db.groups.some((g) => [b.blockerId, b.blockedId].every((u) => members(g.id).includes(u)))).toBe(false);
    }
  });

  const planGroup = (userId: string) => db.memberships.find((m) => m.userId === userId && m.status === 'member')!.groupId;
});

describe('the featured concert', () => {
  const groups = db.groups.filter((g) => g.concertId === FEATURED_CONCERT_ID);
  const joinable = groups.filter((g) => g.status === 'open' || g.status === 'forming');

  it('is scheduled about 40 days ahead, with at least four joinable groups and a full one', () => {
    const concert = find(db.concerts, FEATURED_CONCERT_ID);
    const days = (Date.parse(concert.startsAt) - Date.parse(TODAY)) / 86_400_000;
    expect(concert.status).toBe('scheduled');
    expect(Math.abs(days - 40)).toBeLessThan(3);
    expect(joinable.length).toBeGreaterThanOrEqual(4);
    expect(groups.some((g) => g.status === 'full')).toBe(true);
    expect(joinable.map((g) => g.id)).toContain(DECLINING_GROUP_ID);
  });

  it('has groups that differ in origin, budget, section, style and language', () => {
    const ids = joinable.flatMap((g) => members(g.id));
    const people = ids.map((u) => find(db.users, u));
    const plans = ids.map((u) => planOf(u, FEATURED_CONCERT_ID)!);
    const usd = plans.flatMap((p) => (p.budget ? [convert(p.budget, 'USD')!.minor] : []));
    expect(new Set(plans.map((p) => p.originCountry)).size).toBeGreaterThanOrEqual(5);
    expect(new Set(plans.map((p) => p.ticketSection)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(people.map((u) => u.style)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(people.flatMap((u) => u.languages)).size).toBeGreaterThanOrEqual(5);
    expect(Math.max(...usd) / Math.min(...usd)).toBeGreaterThan(5);
  });
});

it('has several concerts with two or more groups to choose from', () => {
  const perConcert = db.concerts.map((c) => db.groups.filter((g) => g.concertId === c.id && g.status !== 'full').length);
  expect(perConcert.filter((n) => n >= 2).length).toBeGreaterThanOrEqual(7);
});

describe('consistency', () => {
  it('has one active plan and at most one membership per user and concert', () => {
    expect(unique(db.plans.map((p) => `${p.userId} ${p.concertId}`))).toBe(true);
    expect(unique(db.memberships.map((m) => `${m.userId} ${find(db.groups, m.groupId).concertId}`))).toBe(true);
  });

  it('gives everyone in or asking for a group an active plan, and some people a plan without a group', () => {
    for (const m of db.memberships) expect(planOf(m.userId, find(db.groups, m.groupId).concertId)).toBeDefined();
    const grouped = new Set(db.memberships.filter((m) => m.status === 'member').map((m) => m.userId));
    expect(db.plans.some((p) => !grouped.has(p.userId))).toBe(true);
  });

  it('matches group status and organizer to the members', () => {
    for (const g of db.groups) {
      const count = members(g.id).length;
      expect(count).toBeLessThanOrEqual(g.maximumMembers);
      expect(g.status).toBe(count >= g.maximumMembers ? 'full' : count >= 3 ? 'open' : 'forming');
      expect(members(g.id)).toContain(g.organizerId);
    }
  });

  it('ends each membership history with its status, in time order', () => {
    for (const m of db.memberships) {
      const times = m.history.map((h) => h.at);
      expect(m.history.at(-1)!.status).toBe(m.status);
      expect([...times].sort()).toEqual(times);
    }
  });

  it('plans travel around the concert days at the venue', () => {
    for (const p of db.plans) {
      const c = find(db.concerts, p.concertId);
      const { timeZone } = find(db.venues, c.venueId);
      expect(p.arrivalDate <= dateInZone(c.startsAt, timeZone)).toBe(true);
      expect(p.departureDate >= dateInZone(c.endsAt, timeZone)).toBe(true);
    }
  });

  it('keeps budgets realistic in every currency', () => {
    for (const { budget } of db.plans) {
      if (!budget) continue;
      const usd = convert(budget, 'USD')!.minor / 100;
      expect(usd).toBeGreaterThanOrEqual(50);
      expect(usd).toBeLessThanOrEqual(3000);
    }
  });

  it('only asks for same-gender rooms when the person gave a gender', () => {
    for (const p of db.plans) if (p.room?.gender === 'same_only') expect(find(db.users, p.userId).gender).not.toBeNull();
  });

  it('mostly keeps members inside each other’s age range', () => {
    const pairs = db.groups.flatMap((g) => members(g.id).flatMap((a) => members(g.id).filter((b) => b !== a).map((b) => {
      const { min, max } = planOf(a, g.concertId)!.ageRange;
      const age = ageOn(find(db.users, b).birthDate, TODAY);
      return age >= min && age <= max;
    })));
    expect(pairs.filter(Boolean).length / pairs.length).toBeGreaterThan(0.9);
  });

  it('has messages and meeting points only from members, at sensible times', () => {
    for (const m of db.messages) {
      const joined = db.memberships.find((x) => x.groupId === m.groupId && x.userId === m.senderId && x.status === 'member');
      expect(joined && joined.updatedAt < m.sentAt).toBe(true);
      expect(m.sentAt < `${TODAY}T00:00:00.000Z`).toBe(true);
    }
    for (const r of db.reactions) {
      const m = find(db.messages, r.messageId);
      const joined = db.memberships.find((x) => x.groupId === m.groupId && x.userId === r.userId && x.status === 'member');
      expect(joined && joined.updatedAt < r.createdAt && m.sentAt < r.createdAt).toBe(true);
    }
    expect(unique(db.reactions.map((r) => `${r.messageId} ${r.userId}`))).toBe(true);
    for (const p of db.meetingPoints) {
      const g = find(db.groups, p.groupId);
      const wait = Date.parse(find(db.concerts, g.concertId).startsAt) - Date.parse(p.at);
      expect(members(g.id)).toContain(p.setBy);
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(4 * 3_600_000);
    }
  });
});

describe.each(['2026-12-27', '2027-02-28', '2027-03-20', '2028-02-29', '2027-10-25'])('made on %s', (today) => {
  const seed = createSeed(today);

  it('is valid, with upcoming concerts 5 to 200 days ahead and only the finished one in the past', () => {
    expect(databaseSchema.safeParse(seed).success).toBe(true);
    for (const c of seed.concerts) {
      const day = dateInZone(c.startsAt, find(seed.venues, c.venueId).timeZone);
      expect(c.endsAt > c.startsAt).toBe(true);
      if (c.status === 'finished') expect(day < today).toBe(true);
      else expect(day >= addDays(today, 5) && day <= addDays(today, 200)).toBe(true);
    }
  });

  it('starts in the evening at the venue, across clock changes', () => {
    for (const c of seed.concerts) {
      const start = localTime(c.startsAt, find(seed.venues, c.venueId).timeZone);
      expect(start >= '17:00' && start <= '21:30').toBe(true);
    }
  });

  it('has only adults, and past record times', () => {
    expect(seed.users.every((u) => ageOn(u.birthDate, today) >= 18)).toBe(true);
    const all = [...seed.users, ...seed.concerts, ...seed.plans, ...seed.groups, ...seed.memberships, ...seed.messages, ...seed.meetingPoints];
    expect(all.every((x) => x.createdAt <= x.updatedAt && x.updatedAt < `${addDays(today, -1)}T00:00:00.000Z`)).toBe(true);
  });
});
