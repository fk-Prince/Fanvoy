import type { ProfileInput } from '@/domain/models';
import { auth } from '@/services/sample/auth';
import { chat } from '@/services/sample/chat';
import { read, resetDatabase, write } from '@/services/sample/db';
import { demo } from '@/services/sample/demo';
import { ANSWER_DELAY_MS, groups } from '@/services/sample/groups';
import { plans } from '@/services/sample/plans';
import { profile } from '@/services/sample/profile';
import { safety } from '@/services/sample/safety';

import { edit, membership, message, viewAs } from './chat-safety-fixture';

/** The rules as a hostile caller would test them. Each test covers a defect found in review, or a rule across services. */

jest.mock('@/services/sample/seed', () => ({
  createSeed: (today: string) =>
    jest.requireActual<typeof import('./chat-safety-fixture')>('./chat-safety-fixture').createFixture(today),
}));

const code = (value: string) => expect.objectContaining({ code: value });
const profileInput: ProfileInput = {
  displayName: 'Sam', birthDate: '1990-01-01', homeCity: 'Kyoto', homeCountry: 'JP', languages: ['en'], photoUri: null,
  bio: '', style: null, favoriteArtistIds: [], gender: null,
};
const statusOf = (groupId: string, userId: string) =>
  read((db) => db.memberships.find((m) => m.groupId === groupId && m.userId === userId)?.status);

beforeEach(async () => {
  await auth.signOut();
  await resetDatabase();
});
afterEach(() => { jest.useRealTimers(); });

describe('stored records', () => {
  test('cannot be changed through something a service returned', async () => {
    const settings = await safety.getSettings();
    settings.privacy.showPhoto = false;
    const plan = await plans.getMine('c-mine');
    plan!.ageRange.min = 99;
    const point = await chat.setMeetingPoint('g-mine', { place: 'Gate 1', at: '2026-05-01T10:00:00.000Z', note: '', pin: null });
    point.place = 'Somewhere else';
    const view = await groups.get('g-mine');
    view.concert.venue.name = 'Changed';

    expect((await safety.getSettings()).privacy.showPhoto).toBe(true);
    expect((await plans.getMine('c-mine'))!.ageRange.min).toBe(20);
    const again = await groups.get('g-mine');
    expect(again.meetingPoint!.place).toBe('Gate 1');
    expect(again.concert.venue.name).toBe('Harbor Hall');
  });

  test('a change under way cannot undo a reset', async () => {
    const block = safety.block('u-eli');
    // Lets the change reach the queue before the reset does.
    await Promise.resolve();
    await Promise.all([block, resetDatabase()]);
    expect(await read((db) => db.blocks)).toEqual([]);
  });
});

describe('signed out', () => {
  test('every private call says so', async () => {
    await viewAs(null);
    const input = { name: 'Name', maximumMembers: 4 };
    const calls = [
      groups.suggestions('c-match'), groups.get('g-shared'), groups.create('c-match', input), groups.update('g-mine', input),
      groups.requestToJoin('g-match', ''), groups.cancelRequest('g-match'), groups.respond('g-mine', 'x', true),
      groups.leave('g-shared'), groups.removeMember('g-mine', 'u-ben'), groups.passOrganizer('g-mine', 'u-ben'),
      chat.list(), chat.messages('g-shared'), chat.send('g-shared', { clientId: 'x', text: 'Hi' }), chat.markRead('g-shared'),
      chat.react('g-shared', 'm-1', '👍'), chat.setPinned('g-shared', 'm-1', true), chat.pinned('g-shared'),
      chat.clearMeetingPoint('g-shared'), plans.listTrips(), plans.getMine('c-mine'), plans.withdraw('c-mine'),
      profile.getMine(), profile.getPublic('u-ana'), safety.listBlocked(), safety.block('u-ana'),
    ];
    const results = await Promise.allSettled(calls);
    expect(results.map((r) => (r.status === 'rejected' ? r.reason.code : 'answered'))).toEqual(calls.map(() => 'not_signed_in'));
  });

  test('a profile save that overlaps signing out does not sign the account in again', async () => {
    await auth.signIn('google');
    await Promise.all([profile.saveMine(profileInput), auth.signOut()]);
    expect(await read((db) => db.accountUserId)).toBeNull();
  });
});

describe('deleting the account', () => {
  test('leaves no trace, also in reports, and also when the database does not name the account', async () => {
    const { userId } = await auth.signIn('google');
    await profile.saveMine(profileInput);
    await safety.report({ targetType: 'user', targetId: userId, reason: 'other', details: '' });
    await viewAs(null);
    await auth.deleteAccount();
    const saved = await read((db) => db);
    expect(JSON.stringify(saved)).not.toContain(userId);
    expect(saved.reports).toHaveLength(1);
  });

  test('takes along the person’s reactions, and the reactions of others to what they wrote', async () => {
    const { userId } = await auth.signIn('google');
    await profile.saveMine(profileInput);
    await edit((db) => {
      db.memberships.push(membership('g-shared', userId));
      db.messages.push(message('m-sam', 'g-shared', userId, '2026-01-20T12:00:00.000Z'));
      const createdAt = '2026-01-21T12:00:00.000Z';
      db.reactions.push(
        { messageId: 'm-1', userId, emoji: '🎉', createdAt }, { messageId: 'm-1', userId: 'u-ben', emoji: '👍', createdAt },
        { messageId: 'm-sam', userId: 'u-ben', emoji: '👍', createdAt },
      );
    });
    await auth.deleteAccount();
    expect(await read((db) => db.reactions)).toEqual([expect.objectContaining({ messageId: 'm-1', userId: 'u-ben' })]);
  });

  test('a profile save sent after it does not bring the person back', async () => {
    await auth.signIn('google');
    await profile.saveMine(profileInput);
    const [, late] = await Promise.allSettled([auth.deleteAccount(), profile.saveMine({ ...profileInput, displayName: 'Ghost' })]);
    expect(late).toMatchObject({ status: 'rejected', reason: { code: 'not_signed_in' } });
    expect(await read((db) => db.users.map((u) => u.displayName))).not.toContain('Ghost');
  });
});

describe('blocks', () => {
  test('hide a requested group in the trips list, whoever blocked', async () => {
    await edit((db) => {
      db.memberships.push(membership('g-match', 'u-me', 'requested'));
      db.blocks.push({ id: 'b', blockerId: 'u-eli', blockedId: 'u-me', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
    });
    const trips = await plans.listTrips();
    expect(trips.find((t) => t.concert.id === 'c-match')!.openRequests).toEqual([]);
    await expect(groups.get('g-match')).rejects.toEqual(code('not_found'));
  });
});

describe('answers that arrive late', () => {
  const waitForAnswer = () => jest.advanceTimersByTimeAsync(ANSWER_DELAY_MS);

  test.each<[string, () => Promise<unknown>, string | undefined]>([
    ['the viewer blocked a member', () => safety.block('u-eli'), 'left'],
    ['a member blocked the viewer', () => edit((db) => {
      db.blocks.push({ id: 'b', blockerId: 'u-eli', blockedId: 'u-me', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
    }), 'declined'],
    ['the viewer withdrew the plan', () => plans.withdraw('c-match'), 'left'],
    ['the concert was cancelled', () => edit((db) => { db.concerts.find((c) => c.id === 'c-match')!.status = 'cancelled'; }), 'declined'],
    ['the viewer signed out', () => auth.signOut(), 'requested'],
    ['the demo was reset', () => demo.reset(), undefined],
  ])('do not let the viewer in when %s', async (_, change, expected) => {
    jest.useFakeTimers();
    await groups.requestToJoin('g-match', '');
    await change();
    await waitForAnswer();
    expect(await statusOf('g-match', 'u-me')).toBe(expected);
    expect(jest.getTimerCount()).toBe(0);
  });
});

test('access to chat and meeting point ends with the membership', async () => {
  await chat.setMeetingPoint('g-shared', { place: 'Gate 1', at: '2026-05-01T10:00:00.000Z', note: '', pin: null });
  await viewAs('u-ana');
  await groups.removeMember('g-shared', 'u-me');
  await viewAs('u-me');
  const view = await groups.get('g-shared');
  expect(view).toMatchObject({ viewer: { kind: 'removed' }, meetingPoint: null, requests: [] });
  await expect(chat.messages('g-shared')).rejects.toEqual(code('not_allowed'));
  await expect(groups.requestToJoin('g-shared', '')).rejects.toEqual(code('removed_before'));
});

test('no view carries a private field of someone else', async () => {
  await write((db) => {
    db.memberships.push(membership('g-mine', 'u-dee', 'requested'));
    db.messages.push(message('m-new', 'g-shared', 'u-ana', new Date().toISOString()));
    db.reactions.push({ messageId: 'm-new', userId: 'u-ben', emoji: '👍', createdAt: new Date().toISOString() });
  });
  const views = [
    await groups.get('g-shared'), await groups.get('g-mine'), await groups.suggestions('c-match'),
    await chat.list(), await chat.messages('g-shared'), await chat.setPinned('g-shared', 'm-new', true), await profile.getPublic('u-dee'),
  ];
  expect(JSON.stringify(views)).not.toMatch(/birthDate|"age|gender|"budget"|originCity|1996-05-05/);
});
