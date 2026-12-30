import { addDays, dateInZone } from '@/domain/time';
import type { ConcertInput, ConcertView } from '@/domain/models';

import { installApp, membership, NOW, planInput, restartApp, signInWithProfile, TODAY, type App } from './support/sample-fixture';

jest.mock('@/services/sample/seed', () => jest.requireActual('./support/sample-fixture'));

let app: App;
beforeEach(async () => { app = await installApp(); });
afterEach(() => jest.useRealTimers());

const input = (more: Partial<ConcertInput> = {}): ConcertInput => ({
  artist: 'Paper Lanterns', venue: 'Blue Hall', city: 'Lisbon', country: 'PT', pin: { latitude: 38.72, longitude: -9.14 },
  date: '2027-05-20', time: { hour: 21, minute: 30 }, officialUrl: 'https://paperlanterns.example/tour', ...more,
});
/** The fixture's concert by Łuna Véga and Glass Tide, on 10 April at Harbour Dome. */
const osaka = (more: Partial<ConcertInput> = {}) => input({
  artist: 'Glass Tide', venue: 'The Dome', city: 'Osaka', country: 'JP', pin: { latitude: 34, longitude: 135 }, date: '2027-04-10', ...more,
});

const code = (value: string) => expect.objectContaining({ code: value });
const viewAs = (userId: string | null) => app.db.write((db) => { db.accountUserId = userId; });
const add = async (more: Partial<ConcertInput> = {}): Promise<ConcertView> => (await app.concerts.add(input(more))).concert;
const found = async (id: string) =>
  (await app.concerts.search({ query: '', place: null, from: null, to: null, kind: null })).some((c) => c.id === id);
const report = (targetId: string) => app.safety.report({ targetType: 'concert', targetId, reason: 'fake', details: '' });
const count = () => app.db.read((db) => db.concerts.length);

describe('adding a concert', () => {
  it('shows it to everyone at once, as not checked, without saying who added it', async () => {
    const me = await signInWithProfile(app);
    const { concert, isNew } = await app.concerts.add(input());
    expect(isNew).toBe(true);
    expect(concert).toMatchObject({ name: 'Paper Lanterns', unchecked: true, addedByMe: 'editable', joinable: { ok: true } });

    await viewAs(null);
    const seen = await app.concerts.get(concert.id);
    expect(seen).toMatchObject({ unchecked: true, addedByMe: null });
    expect(JSON.stringify(seen)).not.toContain(me.id);
    expect(await found(concert.id)).toBe(true);
    // A name nobody has checked is not offered as a favorite artist.
    expect((await app.profile.listArtists()).map((a) => a.name)).not.toContain('Paper Lanterns');
  });

  it.each([
    ['Lisbon', { latitude: 38.72, longitude: -9.14 }, 'Europe/Lisbon', '2027-05-20T20:30:00.000Z'],
    ['Tokyo', { latitude: 35.68, longitude: 139.65 }, 'Asia/Tokyo', '2027-05-20T12:30:00.000Z'],
    ['Los Angeles', { latitude: 34.05, longitude: -118.24 }, 'America/Los_Angeles', '2027-05-21T04:30:00.000Z'],
  ])('reads the time on the clock where the pin is: %s', async (city, pin, timeZone, startsAt) => {
    await signInWithProfile(app);
    const concert = await add({ city, pin });
    expect(concert).toMatchObject({ startsAt, venue: { timeZone, ...pin } });
    expect(dateInZone(concert.startsAt, timeZone)).toBe('2027-05-20');
  });

  it('needs an account with a profile', async () => {
    await expect(app.concerts.add(input())).rejects.toEqual(code('not_signed_in'));
    await app.auth.signIn('google');
    await expect(app.concerts.add(input())).rejects.toEqual(code('profile_required'));
  });

  it.each([
    'http://paperlanterns.example', 'paperlanterns.example', '', 'not a link', 'https://localhost', 'https://',
    'javascript:alert(1)', 'https://tickets.example@evil.example', 'https://name:secret@evil.example/tour', `https://a.example/${'x'.repeat(500)}`,
  ])('refuses the link "%s"', async (officialUrl) => {
    await signInWithProfile(app);
    const before = await count();
    await expect(app.concerts.add(input({ officialUrl }))).rejects.toEqual(code('invalid'));
    expect(await count()).toBe(before);
  });

  it.each([
    ['no artist', { artist: '  ' }], ['a date that has passed', { date: addDays(TODAY, -1) }], ['a date years away', { date: '2030-01-01' }],
    ['a date that does not exist', { date: '2027-02-30' }],
  ])('refuses %s', async (_, more) => {
    await signInWithProfile(app);
    await expect(app.concerts.add(input(more))).rejects.toEqual(code('invalid'));
  });

  it('allows three new concerts in 24 hours for each person', async () => {
    await signInWithProfile(app);
    for (const artist of ['One', 'Two', 'Three']) await add({ artist });
    await expect(app.concerts.add(input({ artist: 'Four' }))).rejects.toEqual(code('too_many_concerts'));
    // One that is already here is still shown, and does not count.
    expect(await app.concerts.add(osaka())).toMatchObject({ isNew: false });

    const me = await app.db.read((db) => db.accountUserId);
    await viewAs('maya');
    await expect(add({ artist: 'Four' })).resolves.toMatchObject({ addedByMe: 'editable' });
    await viewAs(me);
    jest.setSystemTime(Date.parse(NOW) + 24 * 3_600_000 + 1);
    await expect(add({ artist: 'Five' })).resolves.toMatchObject({ addedByMe: 'editable' });
  });
});

describe('a concert that is already here', () => {
  it.each<[string, Partial<ConcertInput>]>([
    ['with the same details', {}],
    ['written without accents', { artist: ' luna vega ' }],
    ['by both artists', { artist: 'Łuna Véga and Glass Tide' }],
    ['with another spelling of the city and a pin nearby', { city: '大阪市', pin: { latitude: 34.2, longitude: 135.2 } }],
    ['with a pin far from the middle of the same city', { city: 'OSAKA', pin: { latitude: 34.7, longitude: 135.5 } }],
  ])('comes back instead of a second one, %s', async (_, more) => {
    await signInWithProfile(app);
    const before = await count();
    expect(await app.concerts.add(osaka(more))).toMatchObject({ isNew: false, concert: { id: 'osaka', unchecked: false, addedByMe: null } });
    expect(await count()).toBe(before);
  });

  it.each<[string, Partial<ConcertInput>]>([
    ['another artist', { artist: 'Night Ferry' }], ['another date', { date: '2027-04-11' }],
    ['another city', { city: 'Tokyo', pin: { latitude: 35.68, longitude: 139.65 } }],
  ])('is not confused with %s', async (_, more) => {
    await signInWithProfile(app);
    expect(await app.concerts.add(osaka(more))).toMatchObject({ isNew: true });
  });
});

describe('reports', () => {
  it('hide the concert and pause joining once three different people sent one', async () => {
    const me = await signInWithProfile(app);
    const { id } = await add();
    await viewAs('maya');
    await app.plans.save(id, planInput());
    for (let i = 0; i < 3; i++) await report(id);
    await viewAs('leo');
    await report(id);
    // Two people so far. The fan who added it does not count.
    await viewAs(me.id);
    await report(id);
    expect(await found(id)).toBe(true);
    expect(await app.concerts.get(id)).toMatchObject({ joinable: { ok: true } });

    await viewAs('ines');
    await report(id);
    expect(await found(id)).toBe(false);
    expect((await app.concerts.places()).cities).not.toContain('Lisbon');
    expect(await app.concerts.get(id)).toMatchObject({ joinable: { ok: false, reason: 'checking' }, unchecked: true });
    await expect(app.plans.save(id, planInput())).rejects.toEqual(code('concert_closed'));

    // People who were going still see what happened to it, and it cannot simply be added again.
    await viewAs('maya');
    expect((await app.plans.listTrips()).map((t) => t.concert.joinable)).toEqual([{ ok: false, reason: 'checking' }]);
    expect(await app.concerts.add(input())).toMatchObject({ isNew: false, concert: { id } });
    await viewAs(me.id);
    await expect(app.concerts.update(id, input({ venue: 'Red Hall' }))).rejects.toEqual(code('concert_locked'));
  });

  it('take the link and the venue name out of trips, groups and the page, except for the fan who added it', async () => {
    const me = await signInWithProfile(app);
    const { id } = await add();
    await app.plans.save(id, planInput());
    const { id: groupId } = await app.groups.create(id, { name: 'Lisbon crew', maximumMembers: 4 });
    await viewAs('maya');
    await app.plans.save(id, planInput());
    await app.groups.create(id, { name: 'Second crew', maximumMembers: 4 });
    for (const person of ['maya', 'leo', 'ines']) {
      await viewAs(person);
      await report(id);
    }
    const hidden = expect.objectContaining({ id, officialUrl: null, name: 'Paper Lanterns', venue: expect.objectContaining({ name: '', city: 'Lisbon' }) });
    const complete = expect.objectContaining({ id, officialUrl: input().officialUrl, venue: expect.objectContaining({ name: 'Blue Hall' }) });

    await viewAs('maya');
    expect(await app.concerts.get(id)).toEqual(hidden);
    expect(await app.plans.listTrips()).toEqual([expect.objectContaining({ concert: hidden, group: expect.objectContaining({ concert: hidden }) })]);
    expect((await app.groups.get(groupId)).concert).toEqual(hidden);

    await viewAs(me.id);
    expect(await app.plans.listTrips()).toEqual([expect.objectContaining({ concert: complete, group: expect.objectContaining({ concert: complete }) })]);
    // Nothing was lost in the stored concert.
    expect(await app.concerts.get(id)).toEqual(complete);
  });

  it('do not hide a concert that was checked', async () => {
    for (const person of ['maya', 'leo', 'ines']) {
      await viewAs(person);
      await report('osaka');
    }
    expect(await app.concerts.get('osaka')).toMatchObject({ joinable: { ok: true } });
  });

  it('need a concert that exists', async () => {
    await signInWithProfile(app);
    await expect(report('nothing')).rejects.toEqual(code('not_found'));
  });
});

describe('changing a concert', () => {
  it('works for the fan who added it, and leaves nothing of the old details', async () => {
    await signInWithProfile(app);
    const { id } = await add();
    const changed = await app.concerts.update(id, input({
      artist: 'Night Ferry', city: 'Tokyo', country: 'JP', pin: { latitude: 35.68, longitude: 139.65 }, date: '2027-05-21',
    }));
    expect(changed).toMatchObject({
      id, name: 'Night Ferry', startsAt: '2027-05-21T12:30:00.000Z', venue: { city: 'Tokyo', timeZone: 'Asia/Tokyo' }, addedByMe: 'editable',
    });
    expect(await app.db.read((db) => JSON.stringify([db.artists, db.venues]))).not.toMatch(/Paper Lanterns|Lisbon/);
  });

  it('stops once someone else is going, but not because of the own plan', async () => {
    const me = await signInWithProfile(app);
    const { id } = await add();
    await app.plans.save(id, planInput());
    expect((await app.concerts.get(id)).addedByMe).toBe('editable');

    await viewAs('maya');
    await app.plans.save(id, planInput());
    await viewAs(me.id);
    expect((await app.concerts.get(id)).addedByMe).toBe('locked');
    await expect(app.concerts.update(id, input({ venue: 'Red Hall' }))).rejects.toEqual(code('concert_locked'));
    expect((await app.concerts.get(id)).venue.name).toBe('Blue Hall');

    await viewAs('maya');
    await app.plans.withdraw(id);
    await viewAs(me.id);
    expect((await app.concerts.get(id)).addedByMe).toBe('editable');
  });

  it('stops once it was checked', async () => {
    await signInWithProfile(app);
    const { id } = await add();
    await app.db.write((db) => { db.concerts.find((c) => c.id === id)!.checked = true; });
    expect(await app.concerts.get(id)).toMatchObject({ unchecked: false, addedByMe: 'locked' });
  });

  it('is refused for other people, the app’s own concerts and unknown ones', async () => {
    await signInWithProfile(app);
    const { id } = await add();
    await expect(app.concerts.update('osaka', osaka())).rejects.toEqual(code('not_allowed'));
    await expect(app.concerts.update('nothing', input())).rejects.toEqual(code('not_found'));
    await viewAs('maya');
    await expect(app.concerts.update(id, input({ venue: 'Red Hall' }))).rejects.toEqual(code('not_allowed'));
  });

  it('cannot make it a copy of another concert, or break a rule', async () => {
    await signInWithProfile(app);
    const { id } = await add();
    await expect(app.concerts.update(id, osaka())).rejects.toEqual(code('concert_exists'));
    await expect(app.concerts.update(id, input({ officialUrl: 'http://paperlanterns.example' }))).rejects.toEqual(code('invalid'));
    expect((await app.concerts.get(id)).venue.name).toBe('Blue Hall');
  });
});

describe('deleting the account', () => {
  it('keeps concerts that others are going to, without the link to the person, and deletes the rest', async () => {
    const me = await signInWithProfile(app);
    const [planned, grouped, alone] = [await add(), await add({ artist: 'Night Ferry' }), await add({ artist: 'Old Harbour', city: 'Porto' })];
    await app.plans.save(alone.id, planInput());
    await app.db.write((db) => {
      db.groups.push({ ...db.groups[0]!, id: 'g-fan', concertId: grouped.id });
      db.memberships.push(membership('m-fan', 'g-fan', 'maya', 'member', NOW));
    });
    await viewAs('leo');
    await app.plans.save(planned.id, planInput());
    await viewAs(me.id);
    await app.auth.deleteAccount();
    app = restartApp();

    const db = await app.db.read((d) => d);
    expect(JSON.stringify(db)).not.toContain(me.id);
    expect(db.concerts.filter((c) => !c.checked).map((c) => [c.id, c.addedBy])).toEqual([[planned.id, null], [grouped.id, null]]);
    expect(JSON.stringify([db.artists, db.venues])).not.toMatch(/Old Harbour|Porto/);
    expect(await app.concerts.get(planned.id)).toMatchObject({ unchecked: true, addedByMe: null });
  });
});

describe('saved data', () => {
  it('moves the dates of made-up concerts only, also after the fan’s account is gone', async () => {
    await signInWithProfile(app);
    const { id, startsAt } = await add();
    await app.plans.save(id, planInput());
    await app.db.write((db) => {
      const sample = db.concerts.find((c) => c.id === 'osaka')!;
      // The app's made-up concerts have ids like this one. Some of them were added by a made-up fan.
      db.concerts.push({ ...sample, id: 'concert-01' }, { ...sample, id: 'concert-02', addedBy: 'maya', checked: false });
      db.plans.push({ ...db.plans[0]!, id: 'p-sample', concertId: 'concert-01' });
      const point = { place: 'Gate 3', note: '', pin: null, setBy: 'maya', at: startsAt, createdAt: NOW, updatedAt: NOW };
      db.groups.push({ ...db.groups[0]!, id: 'g-fan', concertId: id }, { ...db.groups[0]!, id: 'g-sample', concertId: 'concert-01' });
      db.meetingPoints.push({ ...point, id: 'mp-fan', groupId: 'g-fan' }, { ...point, id: 'mp-sample', groupId: 'g-sample' });
    });

    const dates = () => app.db.read((db) => ({
      starts: [id, 'concert-01', 'concert-02'].map((c) => db.concerts.find((x) => x.id === c)!.startsAt.slice(0, 10)),
      arrivals: db.plans.map((p) => p.arrivalDate),
      meetings: db.meetingPoints.map((m) => m.at.slice(0, 10)),
    }));
    jest.setSystemTime(Date.parse(NOW) + 2 * 86_400_000);
    app = restartApp();
    const moved = { starts: ['2027-05-20', '2027-04-12', '2027-04-12'], arrivals: ['2027-04-09', '2027-04-11'], meetings: ['2027-05-20', '2027-05-22'] };
    expect(await dates()).toEqual(moved);

    await app.db.write((db) => { db.concerts.find((c) => c.id === id)!.addedBy = null; });
    jest.setSystemTime(Date.parse(NOW) + 3 * 86_400_000);
    app = restartApp();
    expect(await dates()).toEqual({
      starts: ['2027-05-20', '2027-04-13', '2027-04-13'], arrivals: ['2027-04-09', '2027-04-12'], meetings: ['2027-05-20', '2027-05-23'],
    });
  });

  it('from before fans could add concerts still loads', async () => {
    const me = await signInWithProfile(app);
    const storage = jest.requireMock<typeof import('@react-native-async-storage/async-storage')>('@react-native-async-storage/async-storage').default;
    const [key] = [...mockDevice.plain.keys()].filter((name) => name.startsWith('fanvoy.sample'));
    const saved = JSON.parse((await storage.getItem(key!))!) as { concerts: Record<string, unknown>[] };
    saved.concerts.forEach((concert) => { delete concert.addedBy; delete concert.checked; });
    await storage.setItem(key!, JSON.stringify(saved));

    app = restartApp();
    expect(await app.profile.getMine()).toEqual(me);
    expect(await app.concerts.get('osaka')).toMatchObject({ unchecked: false, addedByMe: null, joinable: { ok: true } });
  });
});
