import { AppState } from 'react-native';

import { createLive } from '@/services/api/live';

/** Stands in for the phone's WebSocket. The test plays the server. */
class FakeSocket {
  static all: FakeSocket[] = [];
  static get last() { return FakeSocket.all.at(-1)!; }
  sent: { event: string; data: unknown }[] = [];
  closed = false;
  onopen = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  close() { this.closed = true; }
  say(event: string, data: unknown = {}, channel?: string) {
    this.onmessage?.({ data: JSON.stringify({ event, channel, data: JSON.stringify(data) }) });
  }
}

const realSocket = globalThis.WebSocket;
const CHANNEL = 'private-user.me';
let userId: string | null;
let toFront: (state: 'active' | 'background' | 'inactive') => void;
let stop: () => void;
const authorize = jest.fn<Promise<string>, [string, string]>();
const onChanged = jest.fn();
const settle = () => jest.advanceTimersByTimeAsync(0);

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockReturnValue(1);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    toFront = listener;
    return { remove: jest.fn() } as never;
  });
  globalThis.WebSocket = FakeSocket as never;
  FakeSocket.all = [];
  userId = 'me';
  authorize.mockReset().mockResolvedValue('key:signature');
  onChanged.mockReset();
});
afterEach(() => {
  stop();
  globalThis.WebSocket = realSocket;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function open(server: { url: string; key: string } | null = { url: 'ws://192.168.1.20:8090', key: 'public-key' }) {
  const live = createLive({ server, userId: () => userId, authorize, onChanged });
  stop = live.start();
  return live;
}
async function join(socket = FakeSocket.last) {
  socket.say('pusher:connection_established', { socket_id: '12.34', activity_timeout: 30 });
  await settle();
  socket.say('pusher_internal:subscription_succeeded', {}, CHANNEL);
}

test('joins the channel of the signed-in person, and refreshes once for several changes', async () => {
  const live = open();
  expect(FakeSocket.last.url).toBe('ws://192.168.1.20:8090/app/public-key?protocol=7&client=fanvoy&version=1.0');
  expect(live.needsPolling()).toBe(true);
  await join();
  expect(authorize).toHaveBeenCalledWith('12.34', CHANNEL);
  expect(FakeSocket.last.sent).toEqual([{ event: 'pusher:subscribe', data: { channel: CHANNEL, auth: 'key:signature' } }]);
  expect(live.needsPolling()).toBe(false);

  FakeSocket.last.say('changed', { topics: ['chat'] }, CHANNEL);
  FakeSocket.last.say('changed', { topics: ['groups'] }, CHANNEL);
  await jest.advanceTimersByTimeAsync(1000);
  expect(onChanged).toHaveBeenCalledTimes(1);
});

test('says when only chat changed, so that a message does not load everything else', async () => {
  open();
  await join();
  const hear = async (...changes: unknown[]) => {
    onChanged.mockClear();
    changes.forEach((change) => FakeSocket.last.say('changed', change, CHANNEL));
    await jest.advanceTimersByTimeAsync(1000);
    return onChanged.mock.calls;
  };
  expect(await hear({ topics: ['chat'] }, { topics: ['chat'] })).toEqual([['chat']]);
  // More than chat, before or after it, or something this version does not know: everything.
  expect(await hear({ topics: ['groups', 'chat'] })).toEqual([[undefined]]);
  expect(await hear({ topics: ['safety'] }, { topics: ['chat'] })).toEqual([[undefined]]);
  expect(await hear({ topics: ['chat'] }, { topics: ['groups'] })).toEqual([[undefined]]);
  expect(await hear({ topics: ['new-topic'] })).toEqual([[undefined]]);
  expect(await hear({ topics: [] })).toEqual([[undefined]]);
  expect(await hear({})).toEqual([[undefined]]);
  // One wide change does not make the next one wide.
  expect(await hear({ topics: ['chat'] })).toEqual([['chat']]);
});

test('ignores other channels, other events and messages it cannot read', async () => {
  open();
  await join();
  FakeSocket.last.say('changed', {}, 'private-user.someone-else');
  FakeSocket.last.say('something-new', {}, CHANNEL);
  for (const data of ['{', 'null', '[]', 7, undefined]) FakeSocket.last.onmessage!({ data });
  await jest.advanceTimersByTimeAsync(1000);
  expect(onChanged).not.toHaveBeenCalled();
  expect(FakeSocket.all).toHaveLength(1);
});

test('answers a ping, asks when it is quiet, and starts again when nothing comes back', async () => {
  const live = open();
  await join();
  const first = FakeSocket.last;
  first.say('pusher:ping');
  expect(first.sent.at(-1)).toEqual({ event: 'pusher:pong', data: {} });

  await jest.advanceTimersByTimeAsync(30_000);
  expect(first.sent.at(-1)).toEqual({ event: 'pusher:ping', data: {} });
  first.say('pusher:pong');
  await jest.advanceTimersByTimeAsync(20_000);
  expect(live.needsPolling()).toBe(false);

  await jest.advanceTimersByTimeAsync(30_000);
  expect(first.closed).toBe(true);
  expect(live.needsPolling()).toBe(true);
});

test('waits longer after each failure, at most a minute, and refreshes once it is back', async () => {
  const live = open();
  await join();
  for (const seconds of [1, 2, 4, 8, 16, 32, 60, 60]) {
    const count = FakeSocket.all.length;
    FakeSocket.last.onclose!();
    await jest.advanceTimersByTimeAsync(seconds * 1000 - 1);
    expect(FakeSocket.all).toHaveLength(count);
    await jest.advanceTimersByTimeAsync(1);
    expect(FakeSocket.all).toHaveLength(count + 1);
  }
  expect(onChanged).not.toHaveBeenCalled();
  await join();
  await jest.advanceTimersByTimeAsync(1000);
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(live.needsPolling()).toBe(false);

  // It worked, so the next pause is short again.
  const count = FakeSocket.all.length;
  FakeSocket.last.onclose!();
  await jest.advanceTimersByTimeAsync(1000);
  expect(FakeSocket.all).toHaveLength(count + 1);
});

test.each([
  ['the server refuses the channel', () => authorize.mockRejectedValue(new Error('no')), () => FakeSocket.last.say('pusher:connection_established', { socket_id: '1.2' })],
  ['the server reports a problem', () => undefined, () => FakeSocket.last.say('pusher:error', { code: 4001 })],
  ['the server sends no usable welcome', () => undefined, () => FakeSocket.last.say('pusher:connection_established', {})],
  ['nothing answers at all', () => undefined, () => void jest.advanceTimersByTime(15_000)],
])('tries again later when %s', async (_name, prepare, happen) => {
  prepare();
  const live = open();
  happen();
  await settle();
  expect(FakeSocket.all[0]!.closed).toBe(true);
  expect(live.needsPolling()).toBe(true);
  await jest.advanceTimersByTimeAsync(1000);
  expect(FakeSocket.all).toHaveLength(2);
});

test('is connected only while the app is open, and refreshes on coming back', async () => {
  const live = open();
  await join();
  toFront('inactive');
  toFront('active');
  expect(FakeSocket.last.closed).toBe(false);

  toFront('background');
  expect(FakeSocket.last.closed).toBe(true);
  expect(live.needsPolling()).toBe(false);
  await jest.advanceTimersByTimeAsync(300_000);
  expect(FakeSocket.all).toHaveLength(1);

  toFront('active');
  await join();
  await jest.advanceTimersByTimeAsync(1000);
  expect(FakeSocket.all).toHaveLength(2);
  expect(onChanged).toHaveBeenCalledTimes(1);
});

test('follows who is signed in, and a late permission for the last person is not used', async () => {
  let allow: (auth: string) => void = () => undefined;
  authorize.mockImplementationOnce(() => new Promise((resolve) => { allow = resolve; }));
  const live = open();
  const first = FakeSocket.last;
  first.say('pusher:connection_established', { socket_id: '1.2' });
  userId = 'other';
  live.update();
  allow('key:late');
  await settle();
  expect(first).toMatchObject({ closed: true, sent: [] });
  expect(FakeSocket.all).toHaveLength(2);

  userId = null;
  live.update();
  expect(FakeSocket.last.closed).toBe(true);
  expect(live.needsPolling()).toBe(false);
});

test('without a live address it never connects, and screens ask now and then', () => {
  const live = open(null);
  expect(FakeSocket.all).toHaveLength(0);
  expect(live.needsPolling()).toBe(true);
});
