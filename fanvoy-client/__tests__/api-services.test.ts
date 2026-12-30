import { inspect } from 'util';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageManipulator } from 'expo-image-manipulator';

import { readServer } from '@/config/server';
import type { ConcertInput, MessageMedia, PlanInput, ProfileInput } from '@/domain/models';
import { MAXIMUM_VIDEO_BYTES, type ServiceError, type Services } from '@/services/types';
import { createApiServices } from '@/services/api';
import { SETTINGS_KEY } from '@/services/api/safety';
import { localToday } from '@/domain/time';
import { SESSION_KEY } from '@/services/api/session';

import {
  API, challenge, chat, CODE, concert, group, ID, leo, me, meetingPoint, message, PASSWORD, photo, plan, refuse, startServer, suggestion, TOKEN, trip, uuid, type FakeServer,
} from './support/fake-server';

const mockFiles: string[] = [];
const mockDeleted: string[] = [];
/** Sizes of files on the phone. Null: the file is gone. */
const mockSizes = new Map<string, number | null>();
jest.mock('expo-file-system', () => ({
  File: class extends Blob {
    exists: boolean;
    delete: () => void;
    constructor(uri: string) {
      // The address stands for the content, so a test can tell which file was sent.
      super([uri]);
      mockFiles.push(uri);
      this.delete = () => { mockDeleted.push(uri); };
      this.exists = mockSizes.get(uri) !== null;
      if (mockSizes.has(uri)) Object.defineProperty(this, 'size', { value: mockSizes.get(uri) ?? 0 });
    }
  },
}));

let server: FakeServer;
let app: Services;
const code = (value: string) => expect.objectContaining({ name: 'ServiceError', code: value });
/** As a new launch: nothing in memory, and the phone's storage as it was. */
const launch = () => (app = createApiServices({ apiUrl: API, live: null }));
const signIn = () => app.auth.logIn({ email: ' sam@example.com ', password: PASSWORD });

beforeEach(() => {
  mockDevice.plain.clear();
  mockDevice.secure.clear();
  mockFiles.length = 0;
  mockDeleted.length = 0;
  mockSizes.clear();
  server = startServer();
  launch();
});

const { photoUri: _photo, id: _id, createdAt: _c, updatedAt: _u, verification: _v, ...fields } = me;
const profileInput: ProfileInput = { ...fields, photoUri: null };
const { id: _pid, userId: _pu, concertId: _pc, status: _ps, createdAt: _pca, updatedAt: _pua, ...planInput } = plan;
const concertInput: ConcertInput = {
  artist: 'Łuna Véga', venue: 'Harbour Dome', city: 'Osaka', country: 'JP', pin: { latitude: 34.6, longitude: 135.4 },
  date: '2099-04-10', time: { hour: 19, minute: 0 }, officialUrl: 'https://example.com/show',
};
const point = { place: 'Gate 4', at: '2099-04-10T08:00:00.000Z', note: '', pin: null };

describe('every endpoint', () => {
  const G = `/groups/${ID.group}`;
  const C = `/concerts/${ID.concert}`;
  it.each<[string, (s: Services) => Promise<unknown>, unknown, unknown?]>([
    ['GET /profile', (s) => s.profile.getMine(), me],
    [`GET /users/${ID.leo}`, (s) => s.profile.getPublic(ID.leo), leo],
    ['POST /concerts', (s) => s.concerts.add(concertInput), { concert, isNew: true }, concertInput],
    [`PUT ${C}`, (s) => s.concerts.update(ID.concert, concertInput), concert, concertInput],
    [`GET ${C}/plan`, (s) => s.plans.getMine(ID.concert), null],
    [`PUT ${C}/plan`, (s) => s.plans.save(ID.concert, planInput as PlanInput), plan, planInput],
    [`DELETE ${C}/plan`, (s) => s.plans.withdraw(ID.concert), undefined],
    ['GET /trips', (s) => s.plans.listTrips(), [trip]],
    [`GET ${C}/suggestions`, (s) => s.groups.suggestions(ID.concert), [suggestion]],
    [`POST ${C}/groups`, (s) => s.groups.create(ID.concert, { name: 'A', maximumMembers: 4 }), group(), { name: 'A', maximumMembers: 4 }],
    [`GET ${G}`, (s) => s.groups.get(ID.group), group()],
    [`PUT ${G}`, (s) => s.groups.update(ID.group, { name: 'B', maximumMembers: 3 }), group(), { name: 'B', maximumMembers: 3 }],
    [`POST ${G}/request`, (s) => s.groups.requestToJoin(ID.group, 'Hi'), group('requested'), { note: 'Hi' }],
    [`DELETE ${G}/request`, (s) => s.groups.cancelRequest(ID.group), null],
    [`POST ${G}/requests/${ID.membership}`, (s) => s.groups.respond(ID.group, ID.membership, false), group(), { accept: false }],
    [`POST ${G}/leave`, (s) => s.groups.leave(ID.group), undefined],
    [`DELETE ${G}/members/${ID.leo}`, (s) => s.groups.removeMember(ID.group, ID.leo), group()],
    [`POST ${G}/organizer`, (s) => s.groups.passOrganizer(ID.group, ID.leo), group(), { userId: ID.leo }],
    ['GET /chats', (s) => s.chat.list(), [chat]],
    [`GET ${G}/messages`, (s) => s.chat.messages(ID.group), [message(ID.message, 'Hello')]],
    [`POST ${G}/messages`, (s) => s.chat.send(ID.group, { clientId: uuid(41), text: 'Hey' }), message(uuid(41), 'Hey', true), { clientId: uuid(41), text: 'Hey' }],
    [`PUT ${G}/messages/${ID.message}/reaction`, (s) => s.chat.react(ID.group, ID.message, '🎉'),
      { ...message(ID.message, 'Hello'), reactions: [{ userId: ID.me, displayName: 'Sam', emoji: '🎉', isMine: true }] }, { emoji: '🎉' }],
    [`PUT ${G}/messages/${ID.message}/reaction`, (s) => s.chat.react(ID.group, ID.message, null), message(ID.message, 'Hello'), { emoji: null }],
    [`PUT ${G}/messages/${ID.message}/pin`, (s) => s.chat.setPinned(ID.group, ID.message, false), message(ID.message, 'Hello'), { pinned: false }],
    [`GET ${G}/pinned`, (s) => s.chat.pinned(ID.group), [{ ...message(ID.message, 'Hello'), pinnedAt: message(ID.message, '').sentAt }]],
    [`POST ${G}/read`, (s) => s.chat.markRead(ID.group), undefined],
    [`PUT ${G}/meeting-point`, (s) => s.chat.setMeetingPoint(ID.group, point), meetingPoint, point],
    [`DELETE ${G}/meeting-point`, (s) => s.chat.clearMeetingPoint(ID.group), undefined],
    ['GET /blocks', (s) => s.safety.listBlocked(), [{ id: ID.leo, displayName: 'Leo', photoUri: null }]],
    [`PUT /blocks/${ID.leo}`, (s) => s.safety.block(ID.leo), undefined],
    [`DELETE /blocks/${ID.leo}`, (s) => s.safety.unblock(ID.leo), undefined],
    ['POST /reports', (s) => s.safety.report({ targetType: 'app', targetId: 'app', reason: 'other', details: '' }), undefined, { targetType: 'app', targetId: 'app', reason: 'other', details: '' }],
  ])('%s', async (route, call, answer, ...[body]) => {
    // Refused on the phone before signing in, without asking the server.
    await expect(call(app)).rejects.toEqual(code('not_signed_in'));
    expect(server.log).toEqual([]);

    await signIn();
    expect(await call(app)).toEqual(answer);
    expect(server.sent(route)).toEqual([expect.objectContaining({ token: TOKEN, body })]);
  });

  it('shows concerts to guests, and tells the server who asks once signed in', async () => {
    const filter = { query: ' luna & co ', place: { type: 'city', value: 'São Paulo' }, from: '2099-01-01', to: null, kind: null } as const;
    expect(await app.concerts.search(filter)).toEqual([concert]);
    expect(server.log[0]).toMatchObject({ token: null, query: { query: 'luna & co', placeType: 'city', placeValue: 'São Paulo', from: '2099-01-01' } });
    expect(Object.keys(server.log[0]!.query)).toHaveLength(4);
    expect(await app.concerts.places()).toEqual({ cities: ['Osaka'], countries: ['JP'] });
    expect(await app.profile.listArtists()).toHaveLength(1);
    await signIn();
    expect(await app.concerts.get(ID.concert)).toEqual(concert);
    expect(server.log.at(-1)?.token).toBe(TOKEN);
  });
});

describe('when something goes wrong', () => {
  it.each([
    ['a known code', refuse('group_full'), 'group_full'],
    ['too many tries', { status: 429, body: 'Slow down' }, 'too_many_attempts'],
    ['a code from a newer server', refuse('brand_new'), 'unknown'],
    ['a broken server', { status: 500, body: '<html>Oops</html>' }, 'unknown'],
    ['an answer that is no JSON', { body: '<html>Wi-Fi login</html>' }, 'unknown'],
    ['an answer with a missing field', { body: { ...group(), concert: undefined } }, 'unknown'],
    ['an answer with a wrong type', { body: { ...group(), openSpots: 'two' } }, 'unknown'],
    ['nothing where there should be something', { status: 204 }, 'unknown'],
  ])('%s', async (_name, answer, expected) => {
    await signIn();
    server.answer(`GET /groups/${ID.group}`, answer);
    await expect(app.groups.get(ID.group)).rejects.toEqual(code(expected));
  });

  it('understands the answers that hide something', async () => {
    server.answer(`GET /concerts/${ID.concert}`, { body: { ...concert, openGroupCount: null } });
    expect((await app.concerts.get(ID.concert)).openGroupCount).toBeNull();
    await signIn();
    server.answer(`PUT /concerts/${ID.concert}/plan`, refuse('too_many_changes'));
    await expect(app.plans.save(ID.concert, planInput)).rejects.toEqual(code('too_many_changes'));
  });

  it('passes on how long to wait, and leaves out a value that makes no sense', async () => {
    const answer = (retryAfter: unknown) => server.answer('POST /auth/email-code', { status: 429, body: { error: { code: 'too_many_attempts', retryAfter } } });
    answer(42);
    await expect(app.auth.sendCode('sam@example.com')).rejects.toMatchObject({ code: 'too_many_attempts', retryAfter: 42 });
    // Seven days after a declined request.
    answer(604_800);
    await expect(app.auth.sendCode('sam@example.com')).rejects.toMatchObject({ retryAfter: 604_800 });
    for (const odd of ['42', -1, 1.5, null, 1e9]) {
      answer(odd);
      await expect(app.auth.sendCode('sam@example.com')).rejects.toMatchObject({ code: 'too_many_attempts', retryAfter: undefined });
    }
  });

  it('no connection, and no answer within 15 seconds', async () => {
    server.state.offline = true;
    await expect(app.concerts.places()).rejects.toEqual(code('network'));

    jest.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    server.fetch.mockImplementation((_url, init) => {
      signal = init.signal;
      return new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    const waiting = expect(app.concerts.places()).rejects.toEqual(code('network'));
    await jest.advanceTimersByTimeAsync(14_900);
    expect(signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(200);
    await waiting;
    jest.useRealTimers();
  });

  it('never sends an id that could change the address', async () => {
    await signIn();
    server.log.length = 0;
    for (const id of ['..', '../auth/account', 'a?b', 'a/b', '']) {
      await expect(app.groups.leave(id)).rejects.toEqual(code('not_found'));
    }
    expect(server.log).toEqual([]);
  });
});

describe('the session', () => {
  it('offers only the ways to sign in that work, and sends the password exactly as typed', async () => {
    expect(await app.auth.methods()).toEqual(['password']);
    await expect(app.auth.signIn('google')).rejects.toEqual(code('method_unavailable'));
    expect(server.sent('POST /auth/sign-in')).toEqual([]);
    await expect(app.auth.logIn({ email: 'sam@example.com', password: PASSWORD.trim() })).rejects.toEqual(code('credentials_wrong'));
    expect(await app.auth.getSession()).toBeNull();
    expect(await signIn()).toEqual({ userId: ID.me, method: 'password', hasProfile: true });
    const body = server.sent('POST /auth/sign-in').at(-1)?.body;
    expect(body).toEqual({ method: 'password', email: 'sam@example.com', password: PASSWORD, deviceName: expect.any(String) });
  });

  it.each([
    ['signUp', 'POST /auth/sign-up', 'account_exists', 409],
    ['resetPassword', 'POST /auth/password/reset', 'no_account', 404],
    ['resetPassword', 'POST /auth/password/reset', 'account_suspended', 403],
  ] as const)('%s (%s, %s): sends the code with the newest challenge for that address, which it keeps in memory', async (way, route, refusal, status) => {
    const input = { email: ' sam@example.com', password: PASSWORD, code: CODE };
    expect(app.auth.hasCode('sam@example.com')).toBe(false);
    await expect(app.auth[way](input)).rejects.toEqual(code('code_expired'));
    expect(server.log).toEqual([]);

    await app.auth.sendCode(' sam@example.com ');
    expect(server.sent('POST /auth/email-code')[0]?.body).toEqual({ email: 'sam@example.com' });
    await app.auth.sendCode('Sam@Example.com');
    server.answer('POST /auth/email-code', refuse('unknown', 500));
    await expect(app.auth.sendCode('sam@example.com')).rejects.toEqual(code('unknown'));
    expect(app.auth.hasCode(' SAM@example.com')).toBe(true);
    expect(app.auth.hasCode('leo@example.com')).toBe(false);
    expect(JSON.stringify([...mockDevice.plain, ...mockDevice.secure])).not.toContain(challenge(2));

    // A weak password leaves the code as it was, and a wrong code can be corrected.
    await expect(app.auth[way]({ ...input, password: 'password123' })).rejects.toEqual(code('password_weak'));
    await expect(app.auth[way]({ ...input, code: '000000' })).rejects.toEqual(code('code_wrong'));
    expect(app.auth.hasCode('sam@example.com')).toBe(true);
    expect(await app.auth[way](input)).toMatchObject({ method: 'password' });
    expect(server.sent(route).at(-1)?.body).toEqual({
      email: 'sam@example.com', password: PASSWORD, challenge: challenge(2), code: CODE, deviceName: expect.any(String),
    });
    expect(app.auth.hasCode('sam@example.com')).toBe(false);
    expect(await app.auth.getSession()).not.toBeNull();
    await app.auth.signOut();

    // This answer means that the code was right, so it is used up.
    server.answer('POST /auth/email-code', { body: { challenge: challenge(3) } });
    await app.auth.sendCode('sam@example.com');
    server.answer(route, refuse(refusal, status));
    await expect(app.auth[way](input)).rejects.toEqual(code(refusal));
    expect(app.auth.hasCode('sam@example.com')).toBe(false);
    expect(await app.auth.getSession()).toBeNull();
  });

  it('keeps no password anywhere on the phone', async () => {
    await app.auth.sendCode('sam@example.com');
    await app.auth.signUp({ email: 'sam@example.com', password: PASSWORD, code: CODE });
    await app.auth.changePassword({ currentPassword: PASSWORD, newPassword: 'another long one' });
    const kept = JSON.stringify([...mockDevice.plain, ...mockDevice.secure]);
    expect(kept).toContain(TOKEN);
    expect(kept).not.toContain(PASSWORD.trim());
    expect(kept).not.toContain('another long one');
  });

  it('changes the password, names its own notifications, and stays signed in', async () => {
    await expect(app.auth.changePassword({ newPassword: 'another long one' })).rejects.toEqual(code('not_signed_in'));
    await signIn();
    expect(await app.auth.hasPassword()).toBe(true);
    await expect(app.auth.changePassword({ currentPassword: 'wrong', newPassword: 'another long one' })).rejects.toEqual(code('credentials_wrong'));
    expect(await app.auth.getSession()).not.toBeNull();
    await app.auth.changePassword({ currentPassword: PASSWORD, newPassword: ' another long one ' });
    expect(server.sent('PUT /auth/password').at(-1)).toMatchObject({ token: TOKEN });
    expect(server.sent('PUT /auth/password').at(-1)?.body).toEqual({ currentPassword: PASSWORD, newPassword: ' another long one ' });

    mockDevice.secure.set(SESSION_KEY, mockDevice.secure.get(SESSION_KEY)!.replace('"pushToken":null', '"pushToken":"ExponentPushToken[me]"'));
    launch();
    server.state.password = null;
    expect(await app.auth.hasPassword()).toBe(false);
    await app.auth.changePassword({ newPassword: 'the first one' });
    expect(server.sent('PUT /auth/password').at(-1)?.body).toEqual({ newPassword: 'the first one', pushToken: 'ExponentPushToken[me]' });
    expect(await app.auth.hasPassword()).toBe(true);
    expect(await app.auth.getSession()).not.toBeNull();
  });

  it('stays signed in from a version that signed in with a code', async () => {
    await signIn();
    mockDevice.secure.set(SESSION_KEY, mockDevice.secure.get(SESSION_KEY)!.replace('"method":"password"', '"method":"email"'));
    launch();
    expect(await app.auth.getSession()).toEqual({ userId: ID.me, method: 'password', hasProfile: true });
  });

  it('lists the phones, and signs out the others or all of them', async () => {
    await signIn();
    expect(await app.auth.phones!.list()).toEqual(server.state.phones);
    await app.auth.phones!.signOutOthers();
    expect(await app.auth.getSession()).not.toBeNull();
    server.state.offline = true;
    await expect(app.auth.phones!.signOutAll()).rejects.toEqual(code('network'));
    expect(await app.auth.getSession()).not.toBeNull();
    server.state.offline = false;
    await app.auth.phones!.signOutAll();
    expect(await app.auth.getSession()).toBeNull();
    expect(server.sent('DELETE /auth/sessions').map((s) => s.body)).toEqual([{ keepCurrent: true }, { keepCurrent: false }]);
  });

  it('knows who is signed in', async () => {
    await signIn();
  });

  it('keeps the token in secure storage only, and opens as signed in without a connection', async () => {
    await signIn();
    await app.safety.getSettings();
    expect(mockDevice.secure.get(SESSION_KEY)).toContain(TOKEN);
    expect([...mockDevice.plain.values()].join()).not.toContain(TOKEN);

    server.state.offline = true;
    launch();
    expect(await app.auth.getSession()).toEqual({ userId: ID.me, method: 'password', hasProfile: true });
    await expect(app.plans.listTrips()).rejects.toEqual(code('network'));
    expect(await app.auth.getSession()).not.toBeNull();
  });

  it('does not take a token to another server', async () => {
    await signIn();
    app = createApiServices({ apiUrl: 'https://other.example.com', live: null });
    expect(await app.auth.getSession()).toBeNull();
  });

  it.each([['expired', 401, 'not_signed_in'], ['suspended', 403, 'account_suspended']] as const)(
    '%s: signs out once and says why, although several requests find out', async (reason, status, error) => {
      const ended = jest.fn();
      app.auth.onEnded(ended);
      await signIn();
      await app.safety.getSettings();
      server.answer('GET /trips', refuse(error, status));
      server.answer('GET /chats', refuse(error, status));
      const results = await Promise.allSettled([app.plans.listTrips(), app.chat.list()]);
      expect(results.map((r) => r.status === 'rejected' && r.reason.code)).toEqual([error, error]);
      expect(ended).toHaveBeenCalledTimes(1);
      expect(ended).toHaveBeenCalledWith({ userId: ID.me, reason });
      expect(await app.auth.getSession()).toBeNull();
      expect(mockDevice.secure.has(SESSION_KEY)).toBe(false);
      expect(await AsyncStorage.getItem(SETTINGS_KEY)).not.toContain(ID.me);
    });

  it('a late refusal of an old token does not sign out the next person', async () => {
    await signIn();
    let refuseLate: () => void = () => undefined;
    server.answer('GET /trips', () => new Promise((resolve) => { refuseLate = () => resolve(refuse('not_signed_in', 401)); }));
    const late = app.plans.listTrips().catch((error: unknown) => error);
    await new Promise((resolve) => setImmediate(resolve));
    await app.auth.signOut();
    server.answer('POST /auth/sign-in', { body: { token: '2|next', session: { userId: ID.leo, method: 'password', hasProfile: true } } });
    await signIn();
    refuseLate();
    await late;
    expect((await app.auth.getSession())?.userId).toBe(ID.leo);
  });

  it('always signs out on this phone', async () => {
    const ended = jest.fn();
    app.auth.onEnded(ended);
    await signIn();
    await app.auth.signOut();
    expect(server.sent('POST /auth/sign-out')).toEqual([expect.objectContaining({ token: TOKEN, body: {} })]);

    await signIn();
    server.state.offline = true;
    await app.auth.signOut();
    expect(await app.auth.getSession()).toBeNull();
    launch();
    expect(await app.auth.getSession()).toBeNull();
    expect(ended).not.toHaveBeenCalled();
  });

  it('gives a suspended person only a way to delete the account, and keeps nothing of it', async () => {
    server.answer('POST /auth/sign-in', { status: 403, body: { error: { code: 'account_suspended', deletionToken: '9|only-to-delete' } } });
    const ended = jest.fn();
    app.auth.onEnded(ended);
    const refusal: ServiceError = await signIn().then(() => { throw new Error('signed in'); }, (error) => error);
    expect(refusal).toMatchObject({ code: 'account_suspended' });
    expect(refusal.deletionToken).toBe('9|only-to-delete');
    // What a log or a copy of the error would hold.
    expect(`${inspect(refusal)}${JSON.stringify({ ...refusal })}${String(refusal)}`).not.toContain('only-to-delete');
    expect(await app.auth.getSession()).toBeNull();
    expect(JSON.stringify([...mockDevice.plain, ...mockDevice.secure])).not.toContain('only-to-delete');

    server.answer('DELETE /auth/account', { status: 204 });
    await app.auth.deleteAccount({ deletionToken: refusal.deletionToken });
    expect(server.sent('DELETE /auth/account')).toEqual([expect.objectContaining({ token: '9|only-to-delete', body: undefined })]);
    expect(JSON.stringify([...mockDevice.plain, ...mockDevice.secure])).not.toContain('only-to-delete');
    expect(ended).not.toHaveBeenCalled();
  });

  it('deletes the account only when the server did', async () => {
    await signIn();
    server.state.offline = true;
    await expect(app.auth.deleteAccount()).rejects.toEqual(code('network'));
    expect(await app.auth.getSession()).not.toBeNull();
    server.state.offline = false;
    await app.auth.deleteAccount();
    expect(await app.auth.getSession()).toBeNull();
    expect(server.sent('DELETE /auth/account').at(-1)).toMatchObject({ token: TOKEN, body: undefined });
  });

  it('gives the reason when someone turns out to be under 18, with their own session', async () => {
    await signIn();
    await app.auth.deleteAccount({ reason: 'underage' });
    expect(server.sent('DELETE /auth/account')).toEqual([expect.objectContaining({ token: TOKEN, body: { reason: 'underage' } })]);
    expect(await app.auth.getSession()).toBeNull();
  });
});

describe('the profile', () => {
  beforeEach(async () => {
    server = startServer({ hasProfile: false });
    launch();
    await signIn();
  });

  it('is saved without the photo, and then the session knows about it', async () => {
    expect((await app.auth.getSession())?.hasProfile).toBe(false);
    await app.profile.saveMine(profileInput);
    const { photoUri, ...body } = profileInput;
    expect(photoUri).toBeNull();
    expect(server.sent('PUT /profile')[0]?.body).toEqual(body);
    expect((await app.auth.getSession())?.hasProfile).toBe(true);
    expect(server.sent('POST /profile/photo')).toEqual([]);
    expect(server.sent('DELETE /profile/photo')).toEqual([]);
  });

  it('never sends the birth date of someone under 18', async () => {
    await expect(app.profile.saveMine({ ...profileInput, birthDate: `${new Date().getFullYear() - 10}-01-01` })).rejects.toEqual(code('underage'));
    expect(server.sent('PUT /profile')).toEqual([]);
  });

  it('uploads a chosen photo, leaves it alone after that, and removes it', async () => {
    const saved = await app.profile.saveMine({ ...profileInput, photoUri: 'file:///cache/me.jpg' });
    expect(saved.photoUri).toMatch(/^http.*photos\/me/);
    expect(saved.photoError).toBeUndefined();
    // Made smaller while reading it, whatever the size of the original.
    expect(ImageManipulator.manipulate).toHaveBeenCalledWith('file:///cache/me.jpg', { maxWidth: 1024, maxHeight: 1024 });
    expect(mockFiles).toEqual(['file:///cache/me.jpg.small.jpg']);
    expect(mockDeleted).toEqual(['file:///cache/me.jpg.small.jpg']);
    const [upload] = server.sent('POST /profile/photo');
    expect(upload?.form).toBeInstanceOf(FormData);
    expect(server.fetch.mock.calls.find(([url]) => url.endsWith('/profile/photo'))?.[1].headers).not.toHaveProperty('Content-Type');

    await app.profile.saveMine({ ...profileInput, photoUri: saved.photoUri });
    expect(server.sent('POST /profile/photo')).toHaveLength(1);

    expect((await app.profile.saveMine(profileInput)).photoUri).toBeNull();
    expect(server.sent('DELETE /profile/photo')).toHaveLength(1);
  });

  it('is kept when the photo has to wait', async () => {
    server.answer('POST /profile/photo', { status: 429, body: { error: { code: 'too_many_attempts', retryAfter: 7200 } } });
    const saved = await app.profile.saveMine({ ...profileInput, photoUri: 'file:///cache/me.jpg' });
    expect(saved).toMatchObject({ displayName: 'Sam', photoUri: null, photoError: { code: 'too_many_attempts', retryAfter: 7200 } });
    server.answer('POST /profile/photo', refuse('underage', 422));
    await expect(app.profile.saveMine({ ...profileInput, photoUri: 'file:///cache/me.jpg' })).rejects.toEqual(code('underage'));
  });

  it('tells the server about a birth date under 18 without the date or anything else of the form', async () => {
    server.answer('PUT /profile', refuse('underage', 422));
    expect(await app.profile.refuseUnderage()).toBe(true);
    expect(server.sent('PUT /profile').map((s) => s.body)).toEqual([expect.objectContaining({ birthDate: localToday(), displayName: '-', homeCity: '-' })]);
    // Another date is still refused, and without an answer nothing is promised.
    await expect(app.profile.saveMine(profileInput)).rejects.toEqual(code('underage'));
    server.state.offline = true;
    expect(await app.profile.refuseUnderage()).toBe(false);
  });

  it('opens only a secure page for the identity check', async () => {
    await expect(app.profile.startVerification()).rejects.toEqual(code('method_unavailable'));
    for (const url of ['http://check.example.com', 'javascript:alert(1)']) {
      server.answer('POST /profile/verification', { body: { url } });
      await expect(app.profile.startVerification()).rejects.toEqual(code('unknown'));
    }
    server.answer('POST /profile/verification', { body: { url: 'https://check.example.com/s/1' } });
    expect(await app.profile.startVerification()).toBe('https://check.example.com/s/1');
  });
});

describe('photos and videos in a chat', () => {
  const route = `POST /groups/${ID.group}/media`;
  const picture: MessageMedia = { kind: 'photo', uri: 'file:///cache/a.heic', posterUri: null, width: 4000, height: 3000, durationMs: null };
  const video: MessageMedia = { kind: 'video', uri: 'file:///cache/b.mov', posterUri: 'file:///cache/b.png', width: 1080, height: 1920, durationMs: 4000 };
  const send = (media: MessageMedia, text = '') => app.chat.send(ID.group, { clientId: uuid(42), text, media });
  /** What went to the server, with files by where they are on the phone. */
  const fields = () => Promise.all(server.sent(route).map(async ({ form }) => Object.fromEntries(await Promise.all(
    [...form!.entries()].map(async ([name, value]) => [name, typeof value === 'string' ? value : await value.text()] as const),
  ))));
  beforeEach(signIn);

  it('sends a photo as a smaller JPEG, with its text', async () => {
    expect(await send(picture, 'Look')).toEqual({ ...message(uuid(42), 'Look', true), media: photo });
    expect(ImageManipulator.manipulate).toHaveBeenLastCalledWith(picture.uri, { maxWidth: 1600, maxHeight: 1600 });
    expect(await fields()).toEqual([{ clientId: uuid(42), text: 'Look', media: 'file:///cache/a.heic.small.jpg' }]);
    expect(server.fetch.mock.calls.at(-1)?.[1].headers).not.toHaveProperty('Content-Type');
    expect(server.sent(`POST /groups/${ID.group}/messages`)).toEqual([]);
  });

  it('sends a video as it is, with a smaller still picture', async () => {
    await send(video);
    expect(ImageManipulator.manipulate).toHaveBeenLastCalledWith(video.posterUri, { maxWidth: 800, maxHeight: 800 });
    expect(await fields()).toEqual([{ clientId: uuid(42), text: '', media: video.uri, poster: 'file:///cache/b.png.small.jpg' }]);
  });

  it('leaves no smaller copies behind, and keeps what is needed to try again', async () => {
    await send(picture);
    expect(mockDeleted).toEqual(['file:///cache/a.heic.small.jpg']);
    server.state.offline = true;
    await expect(send(video)).rejects.toEqual(code('network'));
    expect(mockDeleted).toEqual(['file:///cache/a.heic.small.jpg', 'file:///cache/b.png.small.jpg']);
  });

  it('sends a video without a still picture when there is none, or when it is gone', async () => {
    await send({ ...video, posterUri: null });
    jest.mocked(ImageManipulator.manipulate).mockImplementationOnce(() => { throw new Error('No such file'); });
    await send(video);
    const bare = { clientId: uuid(42), text: '', media: video.uri };
    expect(await fields()).toEqual([bare, bare]);
  });

  it('refuses a video over the limit on the phone, and takes one of exactly that size', async () => {
    mockSizes.set(video.uri, MAXIMUM_VIDEO_BYTES + 1);
    await expect(send(video)).rejects.toEqual(code('media_too_large'));
    expect(server.sent(route)).toEqual([]);
    mockSizes.set(video.uri, MAXIMUM_VIDEO_BYTES);
    await send(video);
    expect(server.sent(route)).toHaveLength(1);
  });

  it('says that a file which is gone or no picture is wrong, not the connection', async () => {
    for (const media of [picture, video]) {
      mockSizes.set(media.uri, null);
      await expect(send(media)).rejects.toEqual(code('invalid'));
    }
    mockSizes.clear();
    jest.mocked(ImageManipulator.manipulate).mockImplementationOnce(() => { throw new Error('Cannot decode'); });
    await expect(send(picture)).rejects.toEqual(code('invalid'));
    expect(server.sent(route)).toEqual([]);

    server.state.offline = true;
    await expect(send(picture)).rejects.toEqual(code('network'));
    server.state.offline = false;
    server.answer(route, refuse('media_too_large'));
    await expect(send(video)).rejects.toEqual(code('media_too_large'));
  });

  it.each([['photo', picture, 60_000], ['video', video, 300_000]])('gives a %s its own time', async (_kind, media, limit) => {
    jest.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    server.fetch.mockImplementationOnce((_url, init) => {
      signal = init.signal;
      return new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    const waiting = expect(send(media)).rejects.toEqual(code('network'));
    await jest.advanceTimersByTimeAsync(limit - 1000);
    expect(signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(2000);
    await waiting;
    jest.useRealTimers();
  });

  it('passes on that there are too many pins', async () => {
    server.answer(`PUT /groups/${ID.group}/messages/${ID.message}/pin`, refuse('too_many_pins'));
    await expect(app.chat.setPinned(ID.group, ID.message, true)).rejects.toEqual(code('too_many_pins'));
  });
});

describe('settings', () => {
  it('work before signing in and stay on the phone', async () => {
    const first = await app.safety.getSettings();
    await app.safety.saveSettings({ ...first, currency: 'PHP' });
    launch();
    expect(await app.safety.getSettings()).toEqual({ ...first, currency: 'PHP' });
    expect(server.log).toEqual([]);
  });

  it('keep language and currency on the phone, and notifications and privacy in the account', async () => {
    await signIn();
    const first = await app.safety.getSettings();
    expect(first).toMatchObject({ currency: 'USD', ...server.state.settings });

    server.state.offline = true;
    await app.safety.saveSettings({ ...first, currency: 'EUR' });
    expect(await app.safety.getSettings()).toEqual({ ...first, currency: 'EUR' });
    const quiet = { ...first, currency: 'EUR', notifications: { requests: false, messages: false, concertChanges: false } };
    await expect(app.safety.saveSettings(quiet)).rejects.toEqual(code('network'));

    server.state.offline = false;
    expect(await app.safety.saveSettings(quiet)).toEqual(quiet);
    expect(server.sent('PUT /settings').map((s) => s.body)).toEqual([{ notifications: quiet.notifications, privacy: first.privacy }]);
  });
});

describe('the address of the server', () => {
  const at = (apiUrl: string, development: boolean, liveUrl?: string) => () => readServer({ apiUrl, liveUrl, liveKey: 'key' }, development);
  it('is optional, and must be secure outside development', () => {
    expect(readServer({}, false)).toBeNull();
    expect(at('https://api.example.com/', false, 'wss://live.example.com')()).toEqual({
      apiUrl: 'https://api.example.com', live: { url: 'wss://live.example.com', key: 'key' },
    });
    expect(at('http://192.168.1.20:8000', true, 'ws://192.168.1.20:8090')()).toMatchObject({ apiUrl: 'http://192.168.1.20:8000' });
    expect(at('http://api.example.com', false)).toThrow('EXPO_PUBLIC_API_URL');
    expect(at('https://api.example.com', false, 'ws://live.example.com')).toThrow('EXPO_PUBLIC_LIVE_URL');
    for (const wrong of ['ftp://x.example', 'api.example.com', 'https://name:pw@example.com']) expect(at(wrong, true)).toThrow();
  });
});
