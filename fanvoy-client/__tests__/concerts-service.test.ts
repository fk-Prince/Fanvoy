import type { ConcertFilter } from '@/domain/models';

import { installApp, planInput, restartApp, signInWithProfile, type App } from './support/sample-fixture';

jest.mock('@/services/sample/seed', () => jest.requireActual('./support/sample-fixture'));

let app: App;
beforeEach(async () => { app = await installApp(); });
afterEach(() => jest.useRealTimers());

const find = async (more: Partial<ConcertFilter> = {}) =>
  (await app.concerts.search({ query: '', place: null, from: null, to: null, kind: null, ...more })).map((c) => c.id);

describe('concert search (signed out)', () => {
  it('sorts by start, keeps cancelled and postponed shows and leaves out past ones', async () => {
    expect(await find()).toEqual(['osaka', 'cancelled', 'angeles', 'festival', 'postponed']);
  });

  it.each([
    ['artist without accents', 'luna vega', ['osaka', 'cancelled', 'festival', 'postponed']],
    ['other case', 'GLASS', ['osaka', 'angeles', 'festival']],
    ['accents typed for plain text', 'gláss tidé', ['osaka', 'angeles', 'festival']],
    ['festival title', 'ete', ['festival']],
    ['venue', 'canyon', ['angeles']],
    ['city', 'malmo', ['festival']],
    ['words from different fields', '  tide   osaka ', ['osaka']],
    ['one word that does not match', 'tide paris', []],
  ])('finds by %s', async (_, query, expected) => {
    expect(await find({ query })).toEqual(expected);
  });

  it('filters by city, country and kind', async () => {
    expect(await find({ place: { type: 'city', value: 'Malmö' } })).toEqual(['festival']);
    expect(await find({ place: { type: 'country', value: 'US' } })).toEqual(['angeles']);
    expect(await find({ kind: 'festival' })).toEqual(['festival']);
    expect(await find({ kind: 'single', query: 'tide' })).toEqual(['osaka', 'angeles']);
  });

  it('compares dates at the venue, not in UTC', async () => {
    expect(await find({ from: '2027-05-01', to: '2027-05-01' })).toEqual(['angeles']);
    expect(await find({ from: '2027-05-02', to: '2027-05-02' })).toEqual([]);
  });

  it('includes both ends of the range and open ranges', async () => {
    expect(await find({ from: '2027-04-10', to: '2027-04-20' })).toEqual(['osaka', 'cancelled']);
    expect(await find({ from: '2027-05-03' })).toEqual(['festival', 'postponed']);
    expect(await find({ to: '2027-04-10' })).toEqual(['osaka']);
  });

  it('finds a festival on any of its days, but not the day it ends at midnight', async () => {
    // It runs from 4 June to midnight at the end of 6 June in Malmö.
    for (const day of ['2027-06-04', '2027-06-05', '2027-06-06']) expect(await find({ from: day, to: day })).toEqual(['festival']);
    expect(await find({ from: '2027-06-03', to: '2027-06-03' })).toEqual([]);
    expect(await find({ from: '2027-06-07', to: '2027-06-07' })).toEqual([]);
  });

  it('keeps a festival that has started until it ends', async () => {
    jest.setSystemTime(new Date('2027-06-05T12:00:00.000Z'));
    expect(await find()).toEqual(['festival', 'postponed']);
    jest.setSystemTime(new Date('2027-06-06T22:00:00.000Z'));
    expect(await find()).toEqual(['postponed']);
  });

  it('lists places from upcoming concerts only', async () => {
    expect(await app.concerts.places()).toEqual({ cities: ['Los Angeles', 'Malmö', 'Osaka'], countries: ['JP', 'SE', 'US'] });
    jest.setSystemTime(new Date('2027-05-10T12:00:00.000Z'));
    expect(await app.concerts.places()).toEqual({ cities: ['Malmö', 'Osaka'], countries: ['JP', 'SE'] });
  });
});

describe('concert view', () => {
  it('is named after the festival or its artists', async () => {
    expect((await app.concerts.get('festival')).name).toBe('Été Festival');
    expect((await app.concerts.get('osaka')).name).toBe('Łuna Véga and Glass Tide');
    expect((await app.concerts.get('angeles')).name).toBe('Glass Tide');
  });

  it('says whether joining is possible', async () => {
    expect((await app.concerts.get('osaka')).joinable).toEqual({ ok: true });
    expect((await app.concerts.get('postponed')).joinable).toEqual({ ok: true });
    expect((await app.concerts.get('cancelled')).joinable).toEqual({ ok: false, reason: 'cancelled' });
    expect((await app.concerts.get('past')).joinable).toEqual({ ok: false, reason: 'past' });
    expect((await app.concerts.get('finished')).joinable).toEqual({ ok: false, reason: 'past' });
  });

  it('does not tell guests how many groups there are', async () => {
    expect(await app.concerts.get('osaka')).toMatchObject({ goingCount: 0, openGroupCount: null });
    await signInWithProfile(app);
    expect(await app.concerts.get('osaka')).toMatchObject({ openGroupCount: 2 });
  });

  it('counts active plans and groups with space', async () => {
    await signInWithProfile(app);
    await app.plans.save('osaka', planInput());
    expect(await app.concerts.get('osaka')).toMatchObject({ goingCount: 1, openGroupCount: 2 });
    await app.plans.withdraw('osaka');
    await app.db.write((db) => { db.groups[0]!.status = 'full'; db.groups[1]!.status = 'closed'; });
    app = restartApp();
    expect(await app.concerts.get('osaka')).toMatchObject({ goingCount: 0, openGroupCount: 0 });
  });

  it('does not find an unknown concert', async () => {
    await expect(app.concerts.get('nothing')).rejects.toMatchObject({ code: 'not_found' });
  });
});
