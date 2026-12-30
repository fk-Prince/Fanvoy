import AsyncStorage from '@react-native-async-storage/async-storage';

import { statusFor } from '@/domain/group-rules';
import type { Group, Membership, Plan } from '@/domain/models';
import { addDays, localToday } from '@/domain/time';
import { databaseSchema, read, resetDatabase, write, type Database } from '@/services/sample/db';
import { ANSWER_DELAY_MS, groups } from '@/services/sample/groups';
import { DECLINING_GROUP_ID } from '@/services/sample/seed/constants';

let mockSeed: Database;
jest.mock('@/services/sample/seed', () => ({ createSeed: () => mockSeed }));

const T0 = '2026-01-01T00:00:00.000Z';
const stamps = { createdAt: T0, updatedAt: T0 };
const ME = 'me';
const code = (expected: string) => expect.objectContaining({ code: expected });

function user(id: string): Database['users'][number] {
  return {
    id, displayName: id, birthDate: '1996-05-05', homeCity: 'Osaka', homeCountry: 'JP', languages: ['en'], photoUri: null,
    bio: '', style: 'crowd', favoriteArtistIds: ['artist'], gender: null, verification: 'none', ...stamps,
  };
}

function plan(userId: string, concertId: string): Plan {
  const start = addDays(localToday(), 30);
  return {
    id: `plan-${userId}-${concertId}`, userId, concertId, status: 'active', ticketStatus: 'have', ticketSection: 'Floor',
    originCity: 'Osaka', originCountry: 'JP', arrivalDate: start, departureDate: addDays(start, 2),
    budget: { minor: 50_000, currency: 'JPY' }, needs: ['company'], room: null, ageRange: { min: 18, max: 99 }, ...stamps,
  };
}

function concert(id: string, days: number, status: 'scheduled' | 'cancelled' = 'scheduled'): Database['concerts'][number] {
  const date = addDays(localToday(), days);
  return {
    id, title: null, artistIds: ['artist'], venueId: 'venue', startsAt: `${date}T10:00:00.000Z`, endsAt: `${date}T13:00:00.000Z`,
    status, kind: 'single', officialUrl: 'https://example.com', addedBy: null, checked: true, ...stamps,
  };
}

const PEOPLE = [ME, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function emptySeed(): Database {
  return {
    version: 1, seededOn: localToday(), accountUserId: ME,
    users: PEOPLE.map(user),
    artists: [{ id: 'artist', name: 'Artist', genres: ['pop'], ...stamps }],
    venues: [{ id: 'venue', name: 'Hall', city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 35, longitude: 139, ...stamps }],
    concerts: [concert('soon', 30), concert('cancelled', 30, 'cancelled'), concert('past', -3)],
    plans: PEOPLE.flatMap((id) => ['soon', 'cancelled', 'past'].map((c) => plan(id, c))),
    groups: [], memberships: [], messages: [], reactions: [], meetingPoints: [], blocks: [], reports: [], lastRead: {},
    settings: {
      language: 'system', currency: 'JPY', notifications: { requests: true, messages: true, concertChanges: true },
      privacy: { showHomeCity: true, showPhoto: true, showFavoriteArtists: true },
    },
  };
}

function addMembership(groupId: string, userId: string, status: Membership['status'], at = T0): string {
  const id = `${groupId}-${userId}`;
  mockSeed.memberships.push({ id, groupId, userId, status, note: '', history: [{ status, at }], createdAt: at, updatedAt: at });
  return id;
}

/** The first member is the organizer. */
function addGroup(id: string, members: string[], more: Partial<Group> = {}) {
  const maximumMembers = more.maximumMembers ?? 6;
  mockSeed.groups.push({
    id, concertId: 'soon', name: id, organizerId: members[0]!, maximumMembers,
    status: statusFor(members.length, maximumMembers), ...stamps, ...more,
  });
  members.forEach((m, i) => addMembership(id, m, 'member', `2026-01-0${i + 1}T00:00:00.000Z`));
}

const block = (blockerId: string, blockedId: string) =>
  mockSeed.blocks.push({ id: `${blockerId}-${blockedId}`, blockerId, blockedId, ...stamps });
const memberCount = (groupId: string) =>
  read((db) => db.memberships.filter((m) => m.groupId === groupId && m.status === 'member').length);
const relation = async (groupId: string) => (await groups.get(groupId)).viewer.kind;
const organizerAnswers = () => jest.advanceTimersByTimeAsync(ANSWER_DELAY_MS);

beforeEach(async () => {
  jest.useFakeTimers();
  mockSeed = emptySeed();
  await resetDatabase();
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

test('the fixture is a valid database', () => {
  addGroup('g1', ['a', 'b']);
  expect(databaseSchema.safeParse(mockSeed).success).toBe(true);
});

describe('as organizer', () => {
  test('two accepts for the last spot at the same time never make seven', async () => {
    addGroup('mine', [ME, 'a', 'b', 'c', 'd']);
    const first = addMembership('mine', 'e', 'requested');
    const second = addMembership('mine', 'f', 'requested');
    const results = await Promise.allSettled([groups.respond('mine', first, true), groups.respond('mine', second, true)]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(results[1]).toMatchObject({ reason: { code: 'group_full' } });
    expect(await memberCount('mine')).toBe(6);
    expect((await groups.get('mine')).status).toBe('full');
  });

  test('accepting cancels that person’s other requests', async () => {
    addGroup('mine', [ME]);
    addGroup('other', ['a']);
    const request = addMembership('mine', 'e', 'requested');
    addMembership('other', 'e', 'requested');
    expect((await groups.respond('mine', request, true)).members.map((m) => m.id)).toEqual([ME, 'e']);
    expect(await read((db) => db.memberships.find((m) => m.id === 'other-e')?.status)).toBe('left');
  });

  test('blocks and age limits are checked again when accepting, and declining still works', async () => {
    addGroup('mine', [ME, 'a']);
    const blocked = addMembership('mine', 'e', 'requested');
    const tooYoung = addMembership('mine', 'f', 'requested');
    const tooStrict = addMembership('mine', 'h', 'requested');
    block('a', 'e');
    mockSeed.plans.find((p) => p.userId === 'a' && p.concertId === 'soon')!.ageRange = { min: 28, max: 99 };
    mockSeed.users.find((u) => u.id === 'f')!.birthDate = addDays(localToday(), -20 * 366);
    mockSeed.plans.find((p) => p.userId === 'h' && p.concertId === 'soon')!.ageRange = { min: 60, max: 70 };
    for (const request of [blocked, tooYoung, tooStrict]) {
      await expect(groups.respond('mine', request, true)).rejects.toEqual(code('blocked'));
    }
    await groups.respond('mine', blocked, false);
    expect(await memberCount('mine')).toBe(2);
  });

  test('someone who withdrew their plan cannot be accepted', async () => {
    addGroup('mine', [ME]);
    const request = addMembership('mine', 'e', 'requested');
    mockSeed.plans.find((p) => p.userId === 'e' && p.concertId === 'soon')!.status = 'withdrawn';
    await expect(groups.respond('mine', request, true)).rejects.toEqual(code('not_found'));
  });

  test('editing keeps the maximum at or above the member count', async () => {
    addGroup('mine', [ME, 'a', 'b']);
    await expect(groups.update('mine', { name: 'X', maximumMembers: 2 })).rejects.toEqual(code('below_member_count'));
    await expect(groups.update('mine', { name: '  ', maximumMembers: 4 })).rejects.toEqual(code('invalid'));
    expect(await groups.update('mine', { name: ' New name ', maximumMembers: 3 }))
      .toMatchObject({ name: 'New name', maximumMembers: 3, status: 'full', openSpots: 0 });
  });

  test('removing, passing the role and leaving', async () => {
    addGroup('mine', [ME, 'a', 'b', 'c']);
    await expect(groups.removeMember('mine', ME)).rejects.toEqual(code('invalid'));
    await expect(groups.removeMember('mine', 'h')).rejects.toEqual(code('not_found'));
    expect((await groups.removeMember('mine', 'a')).members.map((m) => m.id)).toEqual([ME, 'b', 'c']);
    expect((await groups.passOrganizer('mine', 'c')).viewer.kind).toBe('member');
    await expect(groups.removeMember('mine', 'b')).rejects.toEqual(code('not_allowed'));
    await groups.leave('mine');
    expect(await relation('mine')).toBe('none');
    await expect(groups.leave('mine')).rejects.toEqual(code('not_allowed'));
  });

  test('when the organizer leaves, the longest-standing member takes over; the last one closes the group', async () => {
    addGroup('mine', [ME, 'a', 'b']);
    addGroup('alone', [ME], { concertId: 'past' });
    await groups.leave('mine');
    expect((await groups.get('mine')).members.find((m) => m.isOrganizer)?.id).toBe('a');
    await groups.leave('alone');
    expect((await groups.get('alone')).status).toBe('closed');
  });

  test('is never answered for by the demo', async () => {
    addGroup('mine', [ME]);
    addMembership('mine', 'e', 'requested');
    await groups.get('mine');
    await jest.advanceTimersByTimeAsync(ANSWER_DELAY_MS * 3);
    expect((await groups.get('mine')).requests).toHaveLength(1);
  });
});

test('only the organizer responds, edits, removes or passes the role', async () => {
  addGroup('theirs', ['a', ME, 'b']);
  const request = addMembership('theirs', 'e', 'requested');
  const attempts = [
    groups.respond('theirs', request, true), groups.update('theirs', { name: 'X', maximumMembers: 6 }),
    groups.removeMember('theirs', 'b'), groups.passOrganizer('theirs', ME),
  ];
  for (const attempt of await Promise.allSettled(attempts)) expect(attempt).toMatchObject({ reason: { code: 'not_allowed' } });
  expect((await groups.get('theirs')).requests).toEqual([]);
});

describe('creating', () => {
  const input = { name: 'Ours', maximumMembers: 4 };

  test('makes the viewer organizer of one group per concert', async () => {
    expect(await groups.create('soon', input)).toMatchObject({ name: 'Ours', status: 'forming', viewer: { kind: 'organizer' } });
    await expect(groups.create('soon', input)).rejects.toEqual(code('already_in_group'));
  });

  test('needs a profile, a plan, a joinable concert and valid input', async () => {
    await expect(groups.create('cancelled', input)).rejects.toEqual(code('concert_closed'));
    await expect(groups.create('past', input)).rejects.toEqual(code('concert_closed'));
    await expect(groups.create('nowhere', input)).rejects.toEqual(code('not_found'));
    await expect(groups.create('soon', { ...input, maximumMembers: 7 })).rejects.toEqual(code('invalid'));
    await write((db) => { db.plans = db.plans.filter((p) => p.userId !== ME); });
    await expect(groups.create('soon', input)).rejects.toEqual(code('plan_required'));
    await write((db) => { db.accountUserId = null; });
    await expect(groups.create('soon', input)).rejects.toEqual(code('not_signed_in'));
  });
});

describe('asking to join', () => {
  test('the made-up organizer accepts after the delay and other requests are cancelled', async () => {
    addGroup('g1', ['a', 'b']);
    addGroup('g2', ['c']);
    expect((await groups.requestToJoin('g1', ' Hello ')).viewer.kind).toBe('requested');
    await jest.advanceTimersByTimeAsync(100);
    await groups.requestToJoin('g2', '');
    await jest.advanceTimersByTimeAsync(ANSWER_DELAY_MS - 200);
    expect(await relation('g1')).toBe('requested');
    await jest.advanceTimersByTimeAsync(100);
    expect([await relation('g1'), await relation('g2')]).toEqual(['member', 'none']);
    await organizerAnswers();
    expect([await relation('g1'), await relation('g2')]).toEqual(['member', 'none']);
    expect(await read((db) => db.memberships.find((m) => m.groupId === 'g1' && m.userId === ME)?.note)).toBe('Hello');
  });

  test('one seeded organizer declines', async () => {
    addGroup(DECLINING_GROUP_ID, ['a']);
    await groups.requestToJoin(DECLINING_GROUP_ID, '');
    await organizerAnswers();
    expect(await relation(DECLINING_GROUP_ID)).toBe('declined');
  });

  test('the answer is a decline when the group filled up in the meantime', async () => {
    addGroup('g1', ['a', 'b'], { maximumMembers: 3 });
    await groups.requestToJoin('g1', '');
    await write((db) => { db.groups[0]!.maximumMembers = 2; });
    await organizerAnswers();
    expect(await relation('g1')).toBe('declined');
  });

  test('cancelling and asking again restarts the wait', async () => {
    addGroup('g1', ['a']);
    await groups.requestToJoin('g1', '');
    await jest.advanceTimersByTimeAsync(3000);
    expect((await groups.cancelRequest('g1'))?.viewer.kind).toBe('none');
    await expect(groups.cancelRequest('g1')).rejects.toEqual(code('not_found'));
    await groups.requestToJoin('g1', '');
    await jest.advanceTimersByTimeAsync(3000);
    expect(await relation('g1')).toBe('requested');
    await jest.advanceTimersByTimeAsync(1000);
    expect(await relation('g1')).toBe('member');
  });

  test('requests left from an earlier run are answered once', async () => {
    addGroup('g1', ['a']);
    addMembership('g1', ME, 'requested');
    await Promise.all([groups.get('g1'), groups.get('g1'), groups.suggestions('soon')]);
    const save = jest.mocked(AsyncStorage.setItem);
    save.mockClear();
    await organizerAnswers();
    expect(save).toHaveBeenCalledTimes(1);
    expect(await relation('g1')).toBe('member');
  });

  test('up to three open requests', async () => {
    ['a', 'b', 'c', 'd'].forEach((id) => addGroup(`g-${id}`, [id]));
    for (const id of ['a', 'b', 'c']) await groups.requestToJoin(`g-${id}`, '');
    await expect(groups.requestToJoin('g-d', '')).rejects.toEqual(code('too_many_requests'));
    await expect(groups.requestToJoin('g-a', '')).rejects.toEqual(code('already_requested'));
  });

  test('not after being removed, not for a closed concert, not without a plan', async () => {
    addGroup('g1', ['a']);
    addMembership('g1', ME, 'removed');
    addGroup('g2', ['b'], { concertId: 'cancelled' });
    addGroup('g3', ['c']);
    await expect(groups.requestToJoin('g1', '')).rejects.toEqual(code('removed_before'));
    await expect(groups.requestToJoin('g2', '')).rejects.toEqual(code('concert_closed'));
    await expect(groups.requestToJoin('g3', 'x'.repeat(201))).rejects.toEqual(code('invalid'));
    await write((db) => { db.plans = db.plans.filter((p) => p.userId !== ME); });
    await expect(groups.requestToJoin('g3', '')).rejects.toEqual(code('plan_required'));
    await expect(groups.suggestions('soon')).rejects.toEqual(code('plan_required'));
  });

  test('not outside a member’s age limits, without saying why', async () => {
    addGroup('g1', ['a']);
    mockSeed.plans.find((p) => p.userId === 'a' && p.concertId === 'soon')!.ageRange = { min: 60, max: 70 };
    await expect(groups.requestToJoin('g1', '')).rejects.toEqual(code('not_found'));
    expect(await relation('g1')).toBe('none');
  });
});

describe('suggestions', () => {
  test('leave out full groups, the viewer’s own group and groups that removed them', async () => {
    addGroup('good', ['a', 'b']);
    addGroup('full', ['c', 'd'], { maximumMembers: 2 });
    addGroup('own', [ME]);
    addGroup('removed', ['e']);
    addMembership('removed', ME, 'removed');
    expect((await groups.suggestions('soon')).map((s) => s.group.id)).toEqual(['good']);
    await expect(groups.suggestions('cancelled')).rejects.toEqual(code('concert_closed'));
  });

  test.each([['the viewer blocked a member', ME, 'b'], ['a member blocked the viewer', 'b', ME]])(
    'a block hides the group everywhere when %s', async (_, blocker, blocked) => {
      addGroup('hidden', ['a', 'b']);
      addGroup('visible', ['c']);
      block(blocker, blocked);
      expect((await groups.suggestions('soon')).map((s) => s.group.id)).toEqual(['visible']);
      await expect(groups.get('hidden')).rejects.toEqual(code('not_found'));
      await expect(groups.requestToJoin('hidden', '')).rejects.toEqual(code('not_found'));
    },
  );
});
