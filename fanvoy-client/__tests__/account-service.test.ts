import AsyncStorage from '@react-native-async-storage/async-storage';

import { installApp, membership, NOW, planInput, profileInput, restartApp, signInWithProfile, type App } from './support/sample-fixture';

jest.mock('@/services/sample/seed', () => jest.requireActual('./support/sample-fixture'));

const stamps = { createdAt: NOW, updatedAt: NOW };
let app: App;
beforeEach(async () => { app = await installApp(); });
afterEach(() => jest.useRealTimers());

describe('session', () => {
  it('starts signed out and signs in without a profile', async () => {
    expect(await app.auth.getSession()).toBeNull();
    const session = await app.auth.signIn('google');
    expect(session).toMatchObject({ method: 'google', hasProfile: false });
    expect(await app.auth.getSession()).toEqual(session);
  });

  it.each(['', 'sam', 'sam@', 'a b@example.com'])('refuses the email %p', async (email) => {
    await expect(app.auth.logIn({ email, password: 'made up' })).rejects.toMatchObject({ code: 'invalid' });
    expect(await app.auth.getSession()).toBeNull();
  });

  it.each(['logIn', 'signUp', 'resetPassword'] as const)('%s takes any password, but not none, and an email with spaces around it', async (way) => {
    await expect(app.auth[way]({ email: 'sam@example.com', password: '', code: '' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(app.auth[way]({ email: ' sam@example.com ', password: 'x', code: '' })).resolves.toMatchObject({ method: 'password' });
  });

  it('never keeps a password, not even in the secure record', async () => {
    const secrets = ['first-secret', 'second-secret', 'third-secret', 'fourth-secret'];
    await app.auth.signUp({ email: 'sam@example.com', password: secrets[0]!, code: '' });
    await app.auth.logIn({ email: 'sam@example.com', password: secrets[1]! });
    await app.auth.resetPassword({ email: 'sam@example.com', password: secrets[2]!, code: '' });
    await app.auth.changePassword({ currentPassword: secrets[2]!, newPassword: secrets[3]! });
    const kept = JSON.stringify([...mockDevice.plain, ...mockDevice.secure]);
    for (const secret of secrets) expect(kept).not.toContain(secret);
    expect(Object.keys(JSON.parse(mockDevice.secure.get('fanvoy.session')!) as object).sort()).toEqual(['method', 'passwordSet', 'token', 'userId']);
  });

  it('knows whether the account has a password, and remembers that one was set', async () => {
    await expect(app.auth.hasPassword()).rejects.toMatchObject({ code: 'not_signed_in' });
    await expect(app.auth.changePassword({ newPassword: 'x' })).rejects.toMatchObject({ code: 'not_signed_in' });
    await app.auth.signIn('google');
    expect(await app.auth.hasPassword()).toBe(false);
    await expect(app.auth.changePassword({ newPassword: '' })).rejects.toMatchObject({ code: 'invalid' });
    await app.auth.changePassword({ newPassword: 'x' });
    app = restartApp();
    expect(await app.auth.hasPassword()).toBe(true);
    await app.auth.logIn({ email: 'sam@example.com', password: 'x' });
    expect(await app.auth.hasPassword()).toBe(true);
  });

  it('keeps someone signed in who came with only an email before there were passwords', async () => {
    const user = await signInWithProfile(app);
    mockDevice.secure.set('fanvoy.session', JSON.stringify({ token: 'old', userId: user.id, method: 'email' }));
    app = restartApp();
    expect(await app.auth.getSession()).toEqual({ userId: user.id, method: 'password', hasProfile: true });
  });

  it('has a profile once one is saved, under the same id', async () => {
    const { userId } = await app.auth.signIn('apple');
    expect((await app.profile.saveMine(profileInput())).id).toBe(userId);
    expect(await app.auth.getSession()).toEqual({ userId, method: 'apple', hasProfile: true });
  });

  it('survives a restart', async () => {
    const user = await signInWithProfile(app);
    app = restartApp();
    expect(await app.auth.getSession()).toMatchObject({ userId: user.id, hasProfile: true });
    expect(await app.profile.getMine()).toEqual(user);
  });

  it('keeps the token and the email out of plain storage', async () => {
    await signInWithProfile(app);
    const secure = jest.requireMock<typeof import('expo-secure-store')>('expo-secure-store');
    const { token } = JSON.parse((await secure.getItemAsync('fanvoy.session')) ?? '{}') as { token: string };
    expect(token).toBeTruthy();
    const storage = jest.requireMock<{ default: typeof AsyncStorage }>('@react-native-async-storage/async-storage').default;
    const plain = await storage.getItem('fanvoy.sample.v1');
    expect(plain).toContain('Sam');
    expect(plain).not.toContain(`"${token}"`);
    expect(plain).not.toContain('sam@example.com');
  });

  it('signs out to nothing, also after a restart, and restores everything on the next sign-in', async () => {
    const user = await signInWithProfile(app);
    await app.plans.save('osaka', planInput());
    await app.auth.signOut();
    app = restartApp();

    expect(await app.auth.getSession()).toBeNull();
    expect(await app.db.read((db) => db.accountUserId)).toBeNull();
    await expect(app.profile.getMine()).rejects.toMatchObject({ code: 'not_signed_in' });
    await expect(app.profile.saveMine(profileInput())).rejects.toMatchObject({ code: 'not_signed_in' });
    await expect(app.profile.getPublic('maya')).rejects.toMatchObject({ code: 'not_signed_in' });
    await expect(app.profile.runDemoVerification()).rejects.toMatchObject({ code: 'not_signed_in' });
    await expect(app.plans.listTrips()).rejects.toMatchObject({ code: 'not_signed_in' });
    await expect(app.auth.deleteAccount()).rejects.toMatchObject({ code: 'not_signed_in' });

    expect(await app.auth.logIn({ email: 'sam@example.com', password: 'made up' })).toMatchObject({ userId: user.id, hasProfile: true });
    expect(await app.profile.getMine()).toEqual(user);
    expect(await app.plans.getMine('osaka')).not.toBeNull();
  });

  it('trusts the secure record when the database disagrees', async () => {
    const user = await signInWithProfile(app);
    await app.db.write((db) => { db.accountUserId = null; });
    expect(await app.auth.getSession()).toMatchObject({ hasProfile: true });
    expect(await app.db.read((db) => db.accountUserId)).toBe(user.id);

    // A backup can bring the database back without the secure record.
    await jest.requireMock<typeof import('expo-secure-store')>('expo-secure-store').deleteItemAsync('fanvoy.session');
    expect(await app.auth.getSession()).toBeNull();
    expect(await app.db.read((db) => db.accountUserId)).toBeNull();
    expect(await app.auth.signIn('google')).toMatchObject({ userId: user.id, hasProfile: true });
  });

  it('does not sign out when a session check overlaps a sign-in', async () => {
    await signInWithProfile(app);
    await app.auth.signOut();
    await Promise.all([app.auth.getSession(), app.auth.signIn('google'), app.auth.getSession()]);
    expect(await app.auth.getSession()).toMatchObject({ hasProfile: true });
  });

  it('stores nothing when the request fails', async () => {
    app.db.setControls({ failRequests: true, slow: false });
    await expect(app.auth.signIn('google')).rejects.toMatchObject({ code: 'network' });
    app.db.setControls({ failRequests: false, slow: false });
    expect(await app.auth.getSession()).toBeNull();
  });
});

describe('profile', () => {
  it('is null for someone signed in without one', async () => {
    await app.auth.signIn('google');
    expect(await app.profile.getMine()).toBeNull();
    await expect(app.profile.runDemoVerification()).rejects.toMatchObject({ code: 'profile_required' });
  });

  it('accepts someone who turns 18 today', async () => {
    await expect(signInWithProfile(app, { birthDate: '2009-03-10' })).resolves.toMatchObject({ birthDate: '2009-03-10' });
  });

  it('stores nothing for someone who turns 18 tomorrow', async () => {
    await expect(signInWithProfile(app, { birthDate: '2009-03-11' })).rejects.toMatchObject({ code: 'underage' });
    expect(await app.profile.getMine()).toBeNull();
    expect(await app.db.read((db) => JSON.stringify(db))).not.toMatch(/Sam|2009-03-11/);
    expect(await app.auth.getSession()).toMatchObject({ hasProfile: false });
  });

  it('refuses an edit to under 18 and keeps the old profile', async () => {
    const user = await signInWithProfile(app);
    await expect(app.profile.saveMine(profileInput({ displayName: 'New', birthDate: '2012-01-01' })))
      .rejects.toMatchObject({ code: 'underage' });
    expect(await app.profile.getMine()).toEqual(user);
  });

  it.each([{ displayName: '   ' }, { homeCity: '' }, { birthDate: '1990-02-31' }, { bio: 'x'.repeat(201) }])(
    'refuses %p', async (more) => {
      await expect(signInWithProfile(app, more)).rejects.toMatchObject({ code: 'invalid' });
    });

  it('edits in place and keeps the demo check', async () => {
    const user = await signInWithProfile(app);
    expect((await app.profile.runDemoVerification()).verification).toBe('demo');
    const edited = await app.profile.saveMine(profileInput({ displayName: '  Sam B ', favoriteArtistIds: ['tide', 'tide', 'gone'] }));
    expect(edited).toMatchObject({ id: user.id, displayName: 'Sam B', verification: 'demo', favoriteArtistIds: ['tide'] });
    expect(await app.db.read((db) => db.users.filter((u) => u.id === user.id))).toHaveLength(1);
  });

  it('lists artists by name, also signed out', async () => {
    expect((await app.profile.listArtists()).map((a) => a.name)).toEqual(['Glass Tide', 'Łuna Véga']);
  });
});

describe('what other people see', () => {
  it('never contains a birth date or gender', async () => {
    const me = await signInWithProfile(app);
    await app.db.write((db) => {
      db.groups[0]!.organizerId = me.id;
      db.memberships.push(membership('mine', 'g-maya', me.id, 'member', NOW), membership('asks', 'g-maya', 'leo', 'requested', NOW));
      db.messages.push({ id: 'text', groupId: 'g-maya', senderId: 'maya', text: 'Hi', media: null, sentAt: NOW, pinnedAt: null, status: 'sent', ...stamps });
    });
    const seen = await app.db.read((db) => JSON.stringify([
      app.views.publicUser(db, me.id), app.views.publicUser(db, 'maya'),
      app.views.groupView(db, 'g-maya', me.id), app.views.groupView(db, 'g-maya', null),
      app.views.messageView(db, db.messages[0]!, me.id),
    ]));
    expect(seen).toContain('"requests":[{');
    expect(seen).not.toMatch(/birthDate|gender|1995-05-05|1990-01-01|nonbinary/);
    expect(JSON.stringify(await app.profile.getPublic('maya'))).not.toMatch(/birthDate|gender|1995-05-05/);
  });

  it('follows the privacy choices of the account, and only of the account', async () => {
    const me = await signInWithProfile(app);
    expect(await app.profile.getPublic(me.id)).toMatchObject({ homeCity: 'Kyoto', photoUri: 'file:///sam.jpg', favoriteArtistNames: ['Łuna Véga'] });
    await app.db.write((db) => {
      db.settings.privacy = { showHomeCity: false, showPhoto: false, showFavoriteArtists: false };
    });
    expect(await app.profile.getPublic(me.id)).toMatchObject({ homeCity: '', homeCountry: null, photoUri: null, favoriteArtistNames: [] });
    expect(await app.profile.getPublic('maya')).toMatchObject({ homeCity: 'Osaka', homeCountry: 'JP', photoUri: 'file:///maya.jpg' });
  });

  it.each([['me', 'maya'], ['maya', 'me']])('hides a profile when %s blocked %s', async (blocker, blocked) => {
    const me = await signInWithProfile(app);
    const id = (name: string) => (name === 'me' ? me.id : name);
    await app.db.write((db) => { db.blocks.push({ id: 'b', blockerId: id(blocker), blockedId: id(blocked), ...stamps }); });
    await expect(app.profile.getPublic('maya')).rejects.toMatchObject({ code: 'not_found' });
    await expect(app.profile.getPublic('leo')).resolves.toMatchObject({ id: 'leo' });
  });

  it('does not find an unknown person', async () => {
    await signInWithProfile(app);
    await expect(app.profile.getPublic('nobody')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('group view', () => {
  const point = { id: 'p', groupId: 'g-maya', setBy: 'maya', place: 'Gate 3', note: '', pin: null, at: '2027-04-10T09:00:00.000Z', ...stamps };

  it('shows the meeting point only to members and requests only to the organizer', async () => {
    await app.db.write((db) => {
      db.meetingPoints.push(point);
      db.memberships.push(membership('joined', 'g-maya', 'leo', 'member', NOW), membership('asks', 'g-maya', 'ines', 'requested', NOW));
    });
    const view = (viewer: string | null) => app.db.read((db) => app.views.groupView(db, 'g-maya', viewer));
    expect(await view('maya')).toMatchObject({ viewer: { kind: 'organizer' }, meetingPoint: { place: 'Gate 3' }, requests: [{ membershipId: 'asks' }] });
    expect(await view('leo')).toMatchObject({ viewer: { kind: 'member' }, meetingPoint: { place: 'Gate 3' }, requests: [], openSpots: 2 });
    expect(await view('ines')).toMatchObject({ viewer: { kind: 'requested' }, meetingPoint: null, requests: [] });
    expect(await view(null)).toMatchObject({ viewer: { kind: 'none' }, meetingPoint: null, requests: [] });
  });

  it('uses the newest membership and hides requests from blocked people', async () => {
    await app.db.write((db) => {
      db.meetingPoints.push(point);
      db.memberships.push(membership('new', 'g-maya', 'leo', 'removed', NOW), membership('old', 'g-maya', 'leo', 'left', '2027-02-01T00:00:00.000Z'));
      db.memberships.push(membership('asks', 'g-maya', 'ines', 'requested', NOW));
      db.blocks.push({ id: 'b', blockerId: 'ines', blockedId: 'maya', ...stamps });
    });
    expect(await app.db.read((db) => app.views.groupView(db, 'g-maya', 'leo'))).toMatchObject({ viewer: { kind: 'removed' }, meetingPoint: null });
    expect(await app.db.read((db) => app.views.groupView(db, 'g-maya', 'maya').requests)).toEqual([]);
  });
});

describe('deleting the account', () => {
  it('removes everything about the person and keeps anonymous reports', async () => {
    const me = await signInWithProfile(app);
    await app.plans.save('osaka', planInput());
    await app.plans.save('festival', planInput());
    await app.db.write((db) => {
      // Organizer of Maya's group, waiting for Ines's group, and alone in a group of their own.
      db.groups[0]!.organizerId = me.id;
      db.groups.push({ ...db.groups[0]!, id: 'g-own', concertId: 'postponed', name: 'Secret name' });
      db.memberships.push(
        membership('mine', 'g-maya', me.id, 'member', NOW),
        membership('asked', 'g-ines', me.id, 'requested', NOW),
        membership('alone', 'g-own', me.id, 'member', NOW),
      );
      const message = { groupId: 'g-maya', text: 'Hi', media: null, sentAt: NOW, pinnedAt: null, status: 'sent' as const, ...stamps };
      db.messages.push({ ...message, id: 't1', senderId: me.id }, { ...message, id: 't2', senderId: 'maya' });
      db.meetingPoints.push({ id: 'p', groupId: 'g-maya', setBy: me.id, place: 'Gate 3', note: '', pin: null, at: NOW, ...stamps });
      db.blocks.push({ id: 'b1', blockerId: me.id, blockedId: 'leo', ...stamps }, { id: 'b2', blockerId: 'leo', blockedId: me.id, ...stamps });
      db.reports.push({ id: 'r', reporterId: me.id, targetType: 'user', targetId: 'leo', reason: 'spam', details: 'Ads', status: 'received', ...stamps });
      db.lastRead = { 'g-maya': NOW };
      db.settings.currency = 'JPY';
      db.settings.privacy.showPhoto = false;
    });

    await app.auth.deleteAccount();
    app = restartApp();

    expect(await app.auth.getSession()).toBeNull();
    const db = await app.db.read((d) => d);
    expect(JSON.stringify(db)).not.toContain(me.id);
    expect(JSON.stringify(db)).not.toMatch(/Sam|sam\.jpg|Secret name/);
    expect(db.groups.find((g) => g.id === 'g-maya')).toMatchObject({ organizerId: 'maya', status: 'forming' });
    expect(db.messages.map((m) => m.id)).toEqual(['t2']);
    expect(db).toMatchObject({ accountUserId: null, plans: [], meetingPoints: [], blocks: [], lastRead: {} });
    expect(db.reports).toEqual([expect.objectContaining({ reporterId: 'deleted-user', targetId: 'leo', details: 'Ads' })]);
    expect(db.settings).toMatchObject({ currency: 'EUR', privacy: { showPhoto: true } });
  });

  it('gives a new, empty account afterwards', async () => {
    const me = await signInWithProfile(app);
    await app.auth.deleteAccount();
    const next = await app.auth.logIn({ email: 'sam@example.com', password: 'made up' });
    expect(next.hasProfile).toBe(false);
    expect(next.userId).not.toBe(me.id);
  });

  it('removes someone who is under 18 in the same way', async () => {
    const me = await signInWithProfile(app);
    await app.auth.deleteAccount({ reason: 'underage' });
    expect(await app.auth.getSession()).toBeNull();
    expect(JSON.stringify(await app.db.read((d) => d))).not.toContain(me.id);
  });

  it('works before a profile exists', async () => {
    await app.auth.signIn('google');
    await app.auth.deleteAccount();
    expect(await app.auth.getSession()).toBeNull();
  });
});
