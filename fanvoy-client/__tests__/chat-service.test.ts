import AsyncStorage from '@react-native-async-storage/async-storage';

import type { MessageMedia } from '@/domain/models';
import { localToday } from '@/domain/time';
import { chat } from '@/services/sample/chat';
import { databaseSchema, read, resetDatabase } from '@/services/sample/db';
import { groups } from '@/services/sample/groups';
import { MAXIMUM_PINS, MAXIMUM_VIDEO_BYTES } from '@/services/types';

import { createFixture, edit, message, viewAs } from './chat-safety-fixture';

jest.mock('@/services/sample/seed', () => ({
  createSeed: (today: string) =>
    jest.requireActual<typeof import('./chat-safety-fixture')>('./chat-safety-fixture').createFixture(today),
}));

let mockSize = 5;
jest.mock('expo-file-system', () => ({ File: class { size = mockSize; } }));

const code = (value: string) => expect.objectContaining({ code: value });
const ids = async (groupId: string) => (await chat.messages(groupId)).map((m) => m.id);
const preview = async (groupId: string) => (await chat.list()).find((c) => c.groupId === groupId);
const hello = { clientId: 'client-1', text: '  Hello  ' };
const point = { place: 'North gate', at: '2027-05-01T08:00:00.000Z', note: 'By the clock', pin: null };

const photo: MessageMedia = { kind: 'photo', uri: 'file:///a.jpg', posterUri: null, width: 1200, height: 900, durationMs: null };
const video: MessageMedia = { kind: 'video', uri: 'file:///b.mp4', posterUri: 'file:///b.jpg', width: 900, height: 1600, durationMs: 8000 };
const block = (blockerId: string, blockedId: string) => edit((db) => {
  db.blocks.push({ id: `${blockerId}/${blockedId}`, blockerId, blockedId, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
});
const reactions = async (messageId: string) =>
  (await chat.messages('g-shared')).find((m) => m.id === messageId)?.reactions.map((r) => `${r.displayName} ${r.emoji}`);

beforeEach(() => {
  mockSize = 5;
  return resetDatabase();
});

test('the fixture is a valid database', () => {
  expect(databaseSchema.safeParse(createFixture(localToday())).error).toBeUndefined();
});

describe('who can read and write', () => {
  test('members read messages by time, then by id', async () => {
    expect(await ids('g-shared')).toEqual(['m-1', 'm-2', 'm-3a', 'm-3b', 'm-4']);
    const [first] = await chat.messages('g-shared');
    expect(first).toMatchObject({ isMine: false, sender: { id: 'u-ana', displayName: 'Ana', photoUri: null } });
    expect(first?.sender).not.toHaveProperty('birthDate');
  });

  test('someone who never joined gets nothing', async () => {
    await viewAs('u-eli');
    await expect(chat.messages('g-shared')).rejects.toEqual(code('not_allowed'));
    await expect(chat.send('g-shared', hello)).rejects.toEqual(code('not_allowed'));
    await expect(chat.markRead('g-shared')).rejects.toEqual(code('not_allowed'));
    await expect(chat.react('g-shared', 'm-1', '👍')).rejects.toEqual(code('not_allowed'));
    await expect(chat.setPinned('g-shared', 'm-1', true)).rejects.toEqual(code('not_allowed'));
    await expect(chat.pinned('g-shared')).rejects.toEqual(code('not_allowed'));
    await expect(chat.setMeetingPoint('g-shared', point)).rejects.toEqual(code('not_allowed'));
    await expect(chat.clearMeetingPoint('g-shared')).rejects.toEqual(code('not_allowed'));
  });

  test('leaving ends access at once', async () => {
    await groups.leave('g-shared');
    await expect(chat.messages('g-shared')).rejects.toEqual(code('not_allowed'));
    await expect(chat.send('g-shared', hello)).rejects.toEqual(code('not_allowed'));
    expect(await preview('g-shared')).toBeUndefined();
  });

  test('a removed member and a person still waiting cannot read', async () => {
    for (const status of ['removed', 'requested', 'waitlisted', 'declined'] as const) {
      await edit((db) => {
        for (const m of db.memberships) if (m.groupId === 'g-shared' && m.userId === 'u-me') m.status = status;
      });
      await expect(chat.messages('g-shared')).rejects.toEqual(code('not_allowed'));
    }
  });

  test('signed out and unknown groups are refused', async () => {
    await expect(chat.messages('g-none')).rejects.toEqual(code('not_found'));
    await viewAs(null);
    await expect(chat.messages('g-shared')).rejects.toEqual(code('not_signed_in'));
    await expect(chat.list()).rejects.toEqual(code('not_signed_in'));
  });
});

describe('sending', () => {
  test('stores trimmed text once, however often it is retried', async () => {
    const sent = await chat.send('g-shared', hello);
    expect(sent).toMatchObject({ id: 'client-1', text: 'Hello', status: 'sent', isMine: true });
    expect(await chat.send('g-shared', hello)).toEqual(sent);
    await Promise.all([chat.send('g-shared', { clientId: 'client-2', text: 'Two' }), chat.send('g-shared', { clientId: 'client-2', text: 'Two' })]);
    expect((await ids('g-shared')).slice(5).sort()).toEqual(['client-1', 'client-2']);
  });

  test('refuses empty and very long text, and an id that belongs to another message', async () => {
    await expect(chat.send('g-shared', { clientId: 'x', text: '   ' })).rejects.toEqual(code('invalid'));
    await expect(chat.send('g-shared', { clientId: 'x', text: 'a'.repeat(2001) })).rejects.toEqual(code('invalid'));
    await expect(chat.send('g-shared', { clientId: 'm-1', text: 'Mine now' })).rejects.toEqual(code('invalid'));
    expect(await ids('g-shared')).toHaveLength(5);
  });

  test('a closed group refuses new messages', async () => {
    await edit((db) => { for (const g of db.groups) if (g.id === 'g-shared') g.status = 'closed'; });
    await expect(chat.send('g-shared', hello)).rejects.toEqual(code('group_closed'));
    expect((await preview('g-shared'))?.readOnly).toBe(true);
  });

  test('a cancelled concert keeps the chat readable but refuses changes', async () => {
    expect(await ids('g-cancelled')).toEqual(['m-cancelled']);
    expect(await preview('g-cancelled')).toMatchObject({ readOnly: true, concertName: 'Show c-cancelled' });
    expect((await preview('g-shared'))?.readOnly).toBe(false);
    await expect(chat.send('g-cancelled', hello)).rejects.toEqual(code('concert_closed'));
    await expect(chat.setMeetingPoint('g-cancelled', point)).rejects.toEqual(code('concert_closed'));
  });
});

describe('photos and videos', () => {
  test('a photo or video goes with or without words, and once however often it is retried', async () => {
    const sent = await chat.send('g-shared', { clientId: 'p-1', text: ' ', media: photo });
    expect(sent).toMatchObject({ id: 'p-1', text: '', media: photo, isMine: true });
    expect(await chat.send('g-shared', { clientId: 'p-1', text: '', media: photo })).toEqual(sent);
    expect(await chat.send('g-shared', { clientId: 'p-2', text: ' Look ', media: video })).toMatchObject({ text: 'Look', media: video });
    expect((await chat.messages('g-shared')).filter((m) => m.media).map((m) => m.id).sort()).toEqual(['p-1', 'p-2']);
    expect((await preview('g-shared'))?.lastMessage?.media).not.toBeNull();
  });

  test('refuses a video that is too large, and one that makes no sense', async () => {
    mockSize = MAXIMUM_VIDEO_BYTES + 1;
    await expect(chat.send('g-shared', { clientId: 'v', text: '', media: video })).rejects.toEqual(code('media_too_large'));
    mockSize = MAXIMUM_VIDEO_BYTES;
    await chat.send('g-shared', { clientId: 'v', text: '', media: video });
    await expect(chat.send('g-shared', { clientId: 'w', text: '', media: { ...video, width: 0 } })).rejects.toEqual(code('invalid'));
  });
});

describe('reactions', () => {
  test('one per person: another emoji takes its place, the same one changes nothing, null takes it back', async () => {
    expect((await chat.react('g-shared', 'm-1', '👍')).reactions).toEqual([{ userId: 'u-me', displayName: 'Me', emoji: '👍', isMine: true }]);
    await viewAs('u-ben');
    await chat.react('g-shared', 'm-1', '😂');
    await viewAs('u-me');
    await chat.react('g-shared', 'm-1', '🎉');
    await chat.react('g-shared', 'm-1', '🎉');
    expect(await reactions('m-1')).toEqual(['Me 🎉', 'Ben 😂']);
    await chat.react('g-shared', 'm-1', null);
    await chat.react('g-shared', 'm-1', null);
    expect(await reactions('m-1')).toEqual(['Ben 😂']);
    // Their own message too.
    expect((await chat.react('g-shared', 'm-4', '❤️')).reactions).toHaveLength(1);
  });

  test('refuses an emoji that is not offered', async () => {
    await expect(chat.react('g-shared', 'm-1', '🍕' as never)).rejects.toEqual(code('invalid'));
    expect(await reactions('m-1')).toEqual([]);
  });
});

describe('pins', () => {
  test('any member pins and unpins for everyone, and the last one comes first', async () => {
    await edit((db) => { for (const m of db.messages) if (m.id === 'm-2') m.pinnedAt = '2026-01-15T12:00:00.000Z'; });
    const first = await chat.setPinned('g-shared', 'm-1', true);
    expect(first.pinnedAt).not.toBeNull();
    await viewAs('u-ben');
    expect((await chat.pinned('g-shared')).map((m) => m.id)).toEqual(['m-1', 'm-2']);
    // Pinning again keeps the first time.
    expect((await chat.setPinned('g-shared', 'm-2', true)).pinnedAt).toBe('2026-01-15T12:00:00.000Z');
    expect((await chat.setPinned('g-shared', 'm-1', false)).pinnedAt).toBeNull();
    await chat.setPinned('g-shared', 'm-1', false);
    expect((await chat.pinned('g-shared')).map((m) => m.id)).toEqual(['m-2']);
  });

  test('stops at the limit of the group, also when some cannot be seen', async () => {
    await edit((db) => {
      for (let n = 0; n < MAXIMUM_PINS; n++) {
        db.messages.push({ ...message(`p-${n}`, 'g-shared', n === 0 ? 'u-ana' : 'u-ben', '2026-01-14T12:00:00.000Z'), pinnedAt: '2026-01-15T12:00:00.000Z' });
      }
    });
    await block('u-ana', 'u-me');
    expect(await chat.pinned('g-shared')).toHaveLength(MAXIMUM_PINS - 1);
    await expect(chat.setPinned('g-shared', 'm-2', true)).rejects.toEqual(code('too_many_pins'));
    // One that is pinned already is no new one.
    await chat.setPinned('g-shared', 'p-1', true);
    await chat.setPinned('g-shared', 'p-1', false);
    await chat.setPinned('g-shared', 'm-2', true);
  });
});

describe('reactions and pins alike', () => {
  const both = (groupId: string, messageId: string) =>
    [() => chat.react(groupId, messageId, '👍'), () => chat.setPinned(groupId, messageId, true)];

  test('are refused where nothing can be written, and stay readable', async () => {
    await chat.react('g-shared', 'm-1', '👍');
    await chat.setPinned('g-shared', 'm-1', true);
    await edit((db) => { for (const g of db.groups) if (g.id === 'g-shared') g.status = 'closed'; });
    for (const change of both('g-shared', 'm-1')) await expect(change()).rejects.toEqual(code('group_closed'));
    for (const change of both('g-cancelled', 'm-cancelled')) await expect(change()).rejects.toEqual(code('concert_closed'));
    expect((await chat.pinned('g-shared'))[0]?.reactions).toHaveLength(1);
  });

  test('do not reach a message of another group or one that does not exist', async () => {
    for (const id of ['m-cancelled', 'nothing']) {
      for (const change of both('g-shared', id)) await expect(change()).rejects.toEqual(code('not_found'));
    }
  });

  test.each([['the viewer blocked them', 'u-me', 'u-ben'], ['they blocked the viewer', 'u-ben', 'u-me']])(
    'hide a blocked person when %s', async (_name, blocker, blocked) => {
      await viewAs('u-ben');
      await chat.react('g-shared', 'm-1', '👍');
      await chat.setPinned('g-shared', 'm-2', true);
      await viewAs('u-me');
      expect(await reactions('m-1')).toEqual(['Ben 👍']);
      await block(blocker, blocked);
      expect(await reactions('m-1')).toEqual([]);
      expect(await chat.pinned('g-shared')).toEqual([]);
      for (const change of both('g-shared', 'm-2')) await expect(change()).rejects.toEqual(code('not_found'));
    });

  test('make nothing unread and move no chat up', async () => {
    await chat.markRead('g-shared');
    await viewAs('u-ana');
    for (const change of both('g-shared', 'm-1')) await change();
    await viewAs('u-me');
    expect((await preview('g-shared'))?.unreadCount).toBe(0);
    expect((await chat.list()).map((c) => c.groupId)).toEqual(['g-cancelled', 'g-shared', 'g-mine']);
  });
});

test('demo data saved before photos, reactions and pins existed still loads', async () => {
  const { reactions: _, ...db } = createFixture(localToday());
  const messages = db.messages.map(({ media: _media, pinnedAt: _pinned, ...old }) => old);
  await AsyncStorage.setItem('fanvoy.sample.v1', JSON.stringify({ ...db, messages: [{ ...messages[0], id: 'm-old' }] }));
  expect(await chat.messages('g-shared')).toEqual([expect.objectContaining({ id: 'm-old', media: null, pinnedAt: null, reactions: [] })]);
  await chat.react('g-shared', 'm-old', '👍');
  expect(await reactions('m-old')).toEqual(['Me 👍']);
});

describe('list and unread', () => {
  test('sorts by latest activity', async () => {
    // g-mine has no messages, so its founding on the 1st counts.
    expect((await chat.list()).map((c) => c.groupId)).toEqual(['g-cancelled', 'g-shared', 'g-mine']);
    await chat.send('g-shared', hello);
    const [first] = await chat.list();
    expect(first).toMatchObject({ groupId: 'g-shared', lastMessage: { id: 'client-1' } });
    expect((await preview('g-mine'))?.lastMessage).toBeNull();
  });

  test('counts other people\'s messages since joining, and only new ones after reading', async () => {
    // m-1 is older than the viewer's membership and m-4 is their own.
    expect((await preview('g-shared'))?.unreadCount).toBe(3);
    await chat.markRead('g-shared');
    expect((await preview('g-shared'))?.unreadCount).toBe(0);
    await edit((db) => { db.messages.push(message('m-5', 'g-shared', 'u-ana', '2026-01-14T12:00:00.000Z')); });
    expect((await preview('g-shared'))?.unreadCount).toBe(1);
  });

  test('messages sent while away are not unread after joining again', async () => {
    await chat.markRead('g-shared');
    await edit((db) => {
      db.messages.push(message('m-away', 'g-shared', 'u-ana', '2026-01-15T12:00:00.000Z'));
      for (const m of db.memberships) {
        if (m.groupId === 'g-shared' && m.userId === 'u-me') m.history.push({ status: 'member', at: '2026-01-16T12:00:00.000Z' });
      }
    });
    expect((await preview('g-shared'))?.unreadCount).toBe(0);
  });

  test('marking as read again writes nothing', async () => {
    await chat.markRead('g-shared');
    const saves = jest.mocked(AsyncStorage.setItem).mock.calls.length;
    await chat.markRead('g-shared');
    expect(jest.mocked(AsyncStorage.setItem).mock.calls).toHaveLength(saves);
  });
});

describe('meeting point', () => {
  test('any member can set the one point, and another member can replace or clear it', async () => {
    const first = await chat.setMeetingPoint('g-shared', point);
    expect(first).toMatchObject({ ...point, setBy: 'u-me' });
    await viewAs('u-ben');
    const second = await chat.setMeetingPoint('g-shared', { ...point, place: 'South gate' });
    expect(second).toMatchObject({ id: first.id, place: 'South gate', setBy: 'u-ben' });
    expect(await read((db) => db.meetingPoints)).toEqual([second]);
    expect((await groups.get('g-shared')).meetingPoint).toEqual(second);
    await chat.clearMeetingPoint('g-shared');
    expect((await groups.get('g-shared')).meetingPoint).toBeNull();
  });

  test('keeps the pin exactly, lets another member take it off, and refuses a spot that is not on earth', async () => {
    const pin = { latitude: 35.681236, longitude: 139.767125 };
    await chat.setMeetingPoint('g-shared', { ...point, pin });
    expect((await groups.get('g-shared')).meetingPoint?.pin).toEqual(pin);
    await expect(chat.setMeetingPoint('g-shared', { ...point, pin: { latitude: 91, longitude: 0 } })).rejects.toEqual(code('invalid'));
    await viewAs('u-ben');
    await chat.setMeetingPoint('g-shared', { ...point, pin: null });
    expect((await groups.get('g-shared')).meetingPoint?.pin).toBeNull();
  });

  test('a point saved before pins existed still loads', () => {
    const db = createFixture(localToday());
    const { pin: _, ...old } = { ...point, id: 'mp', groupId: 'g-shared', setBy: 'u-ana', createdAt: point.at, updatedAt: point.at };
    const saved = JSON.parse(JSON.stringify({ ...db, meetingPoints: [old] })) as unknown;
    expect(databaseSchema.parse(saved).meetingPoints[0]).toMatchObject({ place: point.place, pin: null });
  });

  test('refuses a point without a place or a real time', async () => {
    await expect(chat.setMeetingPoint('g-shared', { ...point, place: ' ' })).rejects.toEqual(code('invalid'));
    await expect(chat.setMeetingPoint('g-shared', { ...point, at: 'tomorrow' })).rejects.toEqual(code('invalid'));
  });
});
