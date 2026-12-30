import { ageOn, localToday } from '@/domain/time';
import { auth } from '@/services/sample/auth';
import { chat } from '@/services/sample/chat';
import { read, resetDatabase } from '@/services/sample/db';
import { demo } from '@/services/sample/demo';
import { groups } from '@/services/sample/groups';
import { profile } from '@/services/sample/profile';
import { safety } from '@/services/sample/safety';

import { edit, membership, viewAs } from './chat-safety-fixture';

jest.mock('@/services/sample/seed', () => ({
  createSeed: (today: string) =>
    jest.requireActual<typeof import('./chat-safety-fixture')>('./chat-safety-fixture').createFixture(today),
}));

const code = (value: string) => expect.objectContaining({ code: value });
const statusOf = (groupId: string, userId: string) =>
  read((db) => db.memberships.find((m) => m.groupId === groupId && m.userId === userId)?.status);
const suggested = async () => (await groups.suggestions('c-match')).map((s) => s.group.id);

beforeEach(resetDatabase);

describe('blocking', () => {
  test('hides both people from each other in matches, groups and profiles', async () => {
    expect(await suggested()).toEqual(['g-match']);
    await safety.block('u-eli');

    expect(await suggested()).toEqual([]);
    await expect(groups.get('g-match')).rejects.toEqual(code('not_found'));
    await expect(profile.getPublic('u-eli')).rejects.toEqual(code('not_found'));

    await viewAs('u-eli');
    await expect(profile.getPublic('u-me')).rejects.toEqual(code('not_found'));
    await expect(groups.get('g-mine')).rejects.toEqual(code('not_found'));
  });

  test('works the same when the other person did the blocking', async () => {
    await viewAs('u-eli');
    await safety.block('u-me');
    await viewAs('u-me');
    expect(await suggested()).toEqual([]);
    await expect(groups.get('g-match')).rejects.toEqual(code('not_found'));
    await expect(profile.getPublic('u-eli')).rejects.toEqual(code('not_found'));
    // Nothing tells the viewer about a block they did not make.
    expect(await safety.listBlocked()).toEqual([]);
  });

  test('ends every shared group: the viewer leaves and loses the chat', async () => {
    await safety.block('u-ana');
    expect(await statusOf('g-shared', 'u-me')).toBe('left');
    expect(await statusOf('g-cancelled', 'u-me')).toBe('left');
    expect(await statusOf('g-shared', 'u-ana')).toBe('member');
    await expect(chat.messages('g-shared')).rejects.toEqual(code('not_allowed'));
    expect((await chat.list()).map((c) => c.groupId)).toEqual(['g-mine']);
    await viewAs('u-ana');
    expect((await groups.get('g-shared')).members.map((m) => m.id)).toEqual(['u-ana', 'u-ben']);
  });

  test('in a group the viewer organizes, the blocked person is removed instead', async () => {
    await edit((db) => { db.memberships.push(membership('g-mine', 'u-eli')); });
    await safety.block('u-eli');
    expect(await statusOf('g-mine', 'u-me')).toBe('member');
    expect(await statusOf('g-mine', 'u-eli')).toBe('removed');
    await viewAs('u-eli');
    await expect(chat.messages('g-mine')).rejects.toEqual(code('not_allowed'));
  });

  test('messages are left out in both directions even if both are still members', async () => {
    await edit((db) => {
      const stamp = '2026-02-01T00:00:00.000Z';
      db.blocks.push({ id: 'b-1', blockerId: 'u-ben', blockedId: 'u-me', createdAt: stamp, updatedAt: stamp });
    });
    expect((await chat.messages('g-shared')).map((m) => m.id)).toEqual(['m-1', 'm-3a', 'm-4']);
    expect((await chat.list()).find((c) => c.groupId === 'g-shared')?.unreadCount).toBe(1);
    await viewAs('u-ben');
    expect((await chat.messages('g-shared')).map((m) => m.id)).toEqual(['m-1', 'm-2', 'm-3a', 'm-3b']);
  });

  test('cancels the viewer\'s requests to their groups and declines theirs to the viewer', async () => {
    await edit((db) => {
      db.memberships.push(membership('g-match', 'u-me', 'requested'), membership('g-mine', 'u-eli', 'requested'));
    });
    await safety.block('u-eli');
    expect(await statusOf('g-match', 'u-me')).toBe('left');
    expect(await statusOf('g-mine', 'u-eli')).toBe('declined');
  });

  test('is stored once, never for oneself, and only for real people', async () => {
    await safety.block('u-eli');
    await safety.block('u-eli');
    expect(await read((db) => db.blocks)).toHaveLength(1);
    await expect(safety.block('u-me')).rejects.toEqual(code('invalid'));
    await expect(safety.block('u-none')).rejects.toEqual(code('not_found'));
  });

  test('unblocking removes only the viewer\'s own block', async () => {
    await safety.block('u-eli');
    await viewAs('u-eli');
    await safety.block('u-me');
    await viewAs('u-me');
    expect(await safety.listBlocked()).toEqual([{ id: 'u-eli', displayName: 'Eli', photoUri: null }]);
    await safety.unblock('u-eli');
    expect(await safety.listBlocked()).toEqual([]);
    await expect(profile.getPublic('u-eli')).rejects.toEqual(code('not_found'));

    await viewAs('u-eli');
    await safety.unblock('u-me');
    await viewAs('u-me');
    expect((await profile.getPublic('u-eli')).displayName).toBe('Eli');
    expect(await suggested()).toEqual(['g-match']);
  });
});

describe('reports', () => {
  const report = { reason: 'spam', details: ' Same text again and again ' } as const;

  test('stores a report for each kind of target', async () => {
    await safety.report({ ...report, targetType: 'user', targetId: 'u-ana' });
    await safety.report({ ...report, targetType: 'group', targetId: 'g-shared' });
    await safety.report({ ...report, targetType: 'message', targetId: 'm-1' });
    await safety.report({ ...report, targetType: 'app', targetId: '' });
    const saved = await read((db) => db.reports);
    expect(saved.map((r) => r.targetType)).toEqual(['user', 'group', 'message', 'app']);
    expect(saved[0]).toMatchObject({ reporterId: 'u-me', status: 'received', details: 'Same text again and again' });
  });

  test('refuses unknown targets and invalid input', async () => {
    for (const targetType of ['user', 'group', 'message'] as const) {
      await expect(safety.report({ ...report, targetType, targetId: 'nothing' })).rejects.toEqual(code('not_found'));
    }
    await expect(safety.report({ ...report, details: 'a'.repeat(1001), targetType: 'user', targetId: 'u-ana' }))
      .rejects.toEqual(code('invalid'));
    expect(await read((db) => db.reports)).toEqual([]);
  });
});

describe('settings', () => {
  test('are saved, also while signed out', async () => {
    await viewAs(null);
    const settings = await safety.getSettings();
    const changed = { ...settings, currency: 'EUR', privacy: { ...settings.privacy, showPhoto: false } };
    await safety.saveSettings(changed);
    expect(await safety.getSettings()).toEqual(changed);
  });

  test('invalid settings change nothing', async () => {
    const settings = await safety.getSettings();
    await expect(safety.saveSettings({ ...settings, currency: 'EURO' })).rejects.toEqual(code('invalid'));
    expect(await safety.getSettings()).toEqual(settings);
  });
});

describe('demo tools', () => {
  test('an incoming request comes from the only person who fits', async () => {
    // Ana is blocked, Ben was removed, Dee has a group, Fay wants another age and Olga is outside the viewer's range.
    await safety.block('u-ana');
    expect(await demo.sendIncomingRequest('g-mine')).toBe(true);
    const { requests } = await groups.get('g-mine');
    expect(requests).toMatchObject([{ user: { id: 'u-eli' } }]);
    expect(requests[0]?.note).not.toBe('');
    // Eli had no plan for this concert, and accepting needs one.
    const plan = await read((db) => db.plans.find((p) => p.userId === 'u-eli' && p.concertId === 'c-mine'));
    expect(plan).toMatchObject({ status: 'active', originCity: 'Osaka' });
    const accepted = await groups.respond('g-mine', requests[0]?.membershipId ?? '', true);
    expect(accepted.members.map((m) => m.id)).toEqual(['u-me', 'u-eli']);
    expect(await demo.sendIncomingRequest('g-mine')).toBe(false);
  });

  test('Olga really is outside the range, so the test above means something', async () => {
    const olga = await read((db) => db.users.find((u) => u.id === 'u-old'));
    expect(ageOn(olga?.birthDate ?? '', localToday())).toBeGreaterThan(60);
  });

  test('nobody asks to join a group the viewer does not organize', async () => {
    expect(await demo.sendIncomingRequest('g-shared')).toBe(false);
    expect(await demo.sendIncomingRequest('g-none')).toBe(false);
  });

  test('reset restores the sample data and signs out, even while failures are simulated', async () => {
    await auth.signIn('google');
    await safety.block('u-ana');
    demo.setControls({ failRequests: true, slow: true });
    await expect(safety.getSettings()).rejects.toEqual(code('network'));
    await demo.reset();
    expect(demo.getControls()).toEqual({ failRequests: false, slow: false });
    expect(await read((db) => db.blocks)).toEqual([]);
    expect(await auth.getSession()).toBeNull();
    expect(await read((db) => db.accountUserId)).toBeNull();
  });
});
