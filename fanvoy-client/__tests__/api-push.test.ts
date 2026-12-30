import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';

import { createApiServices } from '@/services/api';
import { pushTarget } from '@/services/api/push';

import { API, ID, PASSWORD, refuse, startServer, type FakeServer } from './support/fake-server';

const mockConfig = { expoConfig: {} as object };
const mockPhone = { allowed: false, canAsk: true, answer: true, first: null as unknown, onTap: null as ((r: unknown) => void) | null };
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { get expoConfig() { return mockConfig?.expoConfig; } } }));
jest.mock('expo', () => ({ ...jest.requireActual<object>('expo'), isRunningInExpoGo: jest.fn(() => false) }));
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 5 },
  getPermissionsAsync: jest.fn(async () => ({ granted: mockPhone.allowed, canAskAgain: mockPhone.canAsk })),
  requestPermissionsAsync: jest.fn(async () => { mockPhone.allowed = mockPhone.answer; mockPhone.canAsk = mockPhone.answer; }),
  setNotificationChannelAsync: jest.fn(async () => null),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[made-up]' })),
  unregisterForNotificationsAsync: jest.fn(async () => undefined),
  addNotificationResponseReceivedListener: jest.fn((listener) => { mockPhone.onTap = listener; return { remove: () => { mockPhone.onTap = null; } }; }),
  getLastNotificationResponse: jest.fn(() => mockPhone.first),
  clearLastNotificationResponse: jest.fn(() => { mockPhone.first = null; }),
}));
const phone = jest.requireMock<Record<string, jest.Mock>>('expo-notifications');

const realOS = Platform.OS;
let server: FakeServer;
const launch = () => createApiServices({ apiUrl: API, live: null });
const signIn = async ({ auth }: ReturnType<typeof launch>) => {
  await auth.logIn({ email: 'sam@example.com', password: PASSWORD });
};
const tap = (data: unknown) => ({ notification: { request: { content: { data } } } });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  mockDevice.plain.clear();
  mockDevice.secure.clear();
  jest.clearAllMocks();
  Object.assign(mockPhone, { allowed: false, canAsk: true, answer: true, first: null, onTap: null });
  jest.mocked(isRunningInExpoGo).mockReturnValue(false);
  mockConfig.expoConfig = { extra: { eas: { projectId: 'project-1' } } };
  server = startServer();
});
afterEach(() => { Platform.OS = realOS; });

describe('what a tapped notification opens', () => {
  it.each([
    [{ type: 'message', groupId: ID.group }, { screen: 'chat', id: ID.group }],
    [{ type: 'request_received', groupId: ID.group }, { screen: 'group', id: ID.group }],
    [{ type: 'request_declined', groupId: ID.group }, { screen: 'group', id: ID.group }],
    [{ type: 'concert_changed', groupId: ID.group, concertId: ID.concert }, { screen: 'group', id: ID.group }],
    [{ type: 'concert_changed', groupId: null, concertId: ID.concert }, { screen: 'concert', id: ID.concert }],
  ])('%j', (data, target) => expect(pushTarget(data)).toEqual(target));

  it.each([
    [undefined], [null], ['text'], [{}],
    [{ type: 'message' }], [{ type: 'message', groupId: null }],
    [{ type: 'message', groupId: '../../settings' }],
    [{ type: 'concert_changed', groupId: null }],
    [{ type: 'concert_changed', groupId: null, concertId: 'https://example.com' }],
    [{ type: 'something_new', groupId: ID.group }],
  ])('nothing for %j', (data) => expect(pushTarget(data)).toBeNull());
});

it('asks for permission only when the person turns it on, and then tells the server', async () => {
  const app = launch();
  await signIn(app);
  await settle();
  expect(await app.push!.status()).toBe('ask');
  expect(phone.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(server.sent('PUT /push-tokens')).toEqual([]);

  expect(await app.push!.turnOn()).toBe('on');
  expect(phone.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(server.sent('PUT /push-tokens')).toEqual([expect.objectContaining({ body: { token: 'ExponentPushToken[made-up]', platform: realOS } })]);

  await app.auth.signOut();
  expect(server.sent('POST /auth/sign-out')).toEqual([expect.objectContaining({ body: { pushToken: 'ExponentPushToken[made-up]' } })]);
  expect(phone.unregisterForNotificationsAsync).not.toHaveBeenCalled();
});

it('stops notifications on the phone itself when the server cannot hear about a sign-out', async () => {
  const app = launch();
  await signIn(app);
  await app.push!.turnOn();
  server.state.offline = true;
  await app.auth.signOut();
  expect(phone.unregisterForNotificationsAsync).toHaveBeenCalledTimes(1);
});

it('stops notifications on the phone when the server ends the session', async () => {
  const app = launch();
  await signIn(app);
  await app.push!.turnOn();
  server.answer('GET /chats', refuse('not_signed_in', 401));
  await expect(app.chat.list()).rejects.toMatchObject({ code: 'not_signed_in' });
  await settle();
  expect(phone.unregisterForNotificationsAsync).toHaveBeenCalledTimes(1);
});

it('stops notifications on the phone when someone signs out while the server hears about it', async () => {
  const app = launch();
  await signIn(app);
  let leaving: Promise<unknown> | undefined;
  server.answer('PUT /push-tokens', () => {
    leaving = app.auth.signOut();
    return { status: 204 };
  });
  await app.push!.turnOn();
  await leaving;
  await settle();
  // That sign-out could not name the phone.
  expect(server.sent('POST /auth/sign-out').map(({ body }) => body)).not.toContainEqual({ pushToken: 'ExponentPushToken[made-up]' });
  expect(phone.unregisterForNotificationsAsync).toHaveBeenCalled();
  expect([...mockDevice.secure.values()].join()).not.toContain('ExponentPushToken');
});

it('says so when the person refuses, or when the server cannot be told', async () => {
  const app = launch();
  await signIn(app);
  mockPhone.answer = false;
  expect(await app.push!.turnOn()).toBe('denied');

  Object.assign(mockPhone, { allowed: true, canAsk: true });
  server.answer('PUT /push-tokens', refuse('brand_new', 500));
  await expect(app.push!.turnOn()).rejects.toMatchObject({ name: 'ServiceError' });
});

it('makes the channel before Android asks', async () => {
  Platform.OS = 'android';
  const app = launch();
  await signIn(app);
  await app.push!.turnOn();
  const [channel] = phone.setNotificationChannelAsync!.mock.invocationCallOrder;
  expect(channel).toBeLessThan(phone.requestPermissionsAsync!.mock.invocationCallOrder[0]!);
});

it.each([
  ['Expo Go on Android', 'expo_go', () => { Platform.OS = 'android'; jest.mocked(isRunningInExpoGo).mockReturnValue(true); }],
  ['no EAS project', 'unavailable', () => { mockConfig.expoConfig = {}; }],
])('stays quiet with %s', async (_name, status, prepare) => {
  prepare();
  const app = launch();
  await signIn(app);
  app.push!.onOpen(jest.fn())();
  expect(await app.push!.status()).toBe(status);
  expect(await app.push!.turnOn()).toBe(status);
  await app.auth.signOut();
  for (const call of Object.values(phone)) if (jest.isMockFunction(call)) expect(call).not.toHaveBeenCalled();
});

it('opens the notification that started the app, later taps, and nothing that is unknown', async () => {
  mockPhone.first = tap({ type: 'message', groupId: ID.group });
  const opened = jest.fn();
  const stop = launch().push!.onOpen(opened);
  await settle();
  expect(opened.mock.calls).toEqual([[{ screen: 'chat', id: ID.group }]]);
  expect(mockPhone.first).toBeNull();

  mockPhone.onTap!(tap({ type: 'concert_changed', groupId: null, concertId: ID.concert }));
  mockPhone.onTap!(tap({ url: 'https://example.com' }));
  expect(opened.mock.calls.slice(1)).toEqual([[{ screen: 'concert', id: ID.concert }]]);
  stop();
  expect(mockPhone.onTap).toBeNull();
});
