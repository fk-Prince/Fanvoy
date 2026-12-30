import type { PlanInput } from '@/domain/models';

import { installApp, membership, NOW, planInput, restartApp, signInWithProfile, type App } from './support/sample-fixture';

jest.mock('@/services/sample/seed', () => jest.requireActual('./support/sample-fixture'));

let app: App;
beforeEach(async () => { app = await installApp(); });
afterEach(() => jest.useRealTimers());

describe('saving a plan', () => {
  it('needs a session and then a profile', async () => {
    await expect(app.plans.save('osaka', planInput())).rejects.toMatchObject({ code: 'not_signed_in' });
    await expect(app.plans.getMine('osaka')).rejects.toMatchObject({ code: 'not_signed_in' });
    await app.auth.signIn('google');
    await expect(app.plans.save('osaka', planInput())).rejects.toMatchObject({ code: 'profile_required' });
    await expect(app.plans.listTrips()).rejects.toMatchObject({ code: 'profile_required' });
  });

  it('stores the plan and keeps it after a restart', async () => {
    const me = await signInWithProfile(app);
    expect(await app.plans.getMine('osaka')).toBeNull();
    const plan = await app.plans.save('osaka', planInput());
    expect(plan).toMatchObject({ ...planInput(), userId: me.id, concertId: 'osaka', status: 'active' });
    app = restartApp();
    expect(await app.plans.getMine('osaka')).toEqual(plan);
  });

  it('updates the one plan for a concert', async () => {
    await signInWithProfile(app);
    const first = await app.plans.save('osaka', planInput());
    const second = await app.plans.save('osaka', planInput({ originCity: 'Nara', ticketSection: '  ' }));
    expect(second).toMatchObject({ id: first.id, createdAt: first.createdAt, originCity: 'Nara', ticketSection: null });
    expect(await app.db.read((db) => db.plans)).toHaveLength(1);
  });

  it('widens age limits that were saved between the steps, and never narrows them', async () => {
    await signInWithProfile(app);
    await app.plans.save('osaka', planInput());
    await app.db.write((db) => { db.plans[0]!.ageRange = { min: 23, max: 41 }; });
    app = restartApp();
    expect((await app.plans.getMine('osaka'))?.ageRange).toEqual({ min: 18, max: 44 });
  });

  it.each<[string, Partial<PlanInput>]>([
    ['leaving before arriving', { departureDate: '2027-04-08' }],
    ['a reversed age range', { ageRange: { min: 40, max: 30 } }],
    ['too few ages', { ageRange: { min: 25, max: 29 } }],
    ['ages between the steps', { ageRange: { min: 20, max: 44 } }],
    ['an age range below 18', { ageRange: { min: 16, max: 30 } }],
    ['a room need without choices', { needs: ['room'] }],
    ['room choices without the need', { room: { type: 'own_room', gender: 'any' } }],
    ['no needs', { needs: [] }],
    ['no origin', { originCity: ' ' }],
    ['part of a minor unit', { budget: { minor: 10.5, currency: 'EUR' } }],
  ])('refuses %s', async (_, more) => {
    await signInWithProfile(app);
    await expect(app.plans.save('osaka', planInput(more))).rejects.toMatchObject({ code: 'invalid' });
    expect(await app.plans.getMine('osaka')).toBeNull();
  });

  it('allows a postponed concert, but not a cancelled, past or unknown one', async () => {
    await signInWithProfile(app);
    await expect(app.plans.save('postponed', planInput())).resolves.toMatchObject({ status: 'active' });
    await expect(app.plans.save('cancelled', planInput())).rejects.toMatchObject({ code: 'concert_closed' });
    await expect(app.plans.save('past', planInput())).rejects.toMatchObject({ code: 'concert_closed' });
    await expect(app.plans.save('nothing', planInput())).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('withdrawing', () => {
  it('ends the group membership and requests for that concert only', async () => {
    const me = await signInWithProfile(app);
    await app.plans.save('osaka', planInput());
    await app.plans.save('festival', planInput());
    await app.db.write((db) => {
      db.groups[0]!.organizerId = me.id;
      db.memberships.push(
        membership('mine', 'g-maya', me.id, 'member', NOW),
        membership('asked', 'g-leo', me.id, 'requested', NOW),
        membership('other', 'g-ines', me.id, 'requested', NOW),
      );
    });
    await app.plans.withdraw('osaka');

    expect(await app.plans.getMine('osaka')).toBeNull();
    const db = await app.db.read((d) => d);
    const status = (id: string) => db.memberships.find((m) => m.id === id)?.status;
    expect([status('mine'), status('asked'), status('other')]).toEqual(['left', 'left', 'requested']);
    expect(db.groups[0]).toMatchObject({ organizerId: 'maya', status: 'forming' });
    expect((await app.plans.listTrips()).map((t) => t.concert.id)).toEqual(['festival']);
  });

  it('needs an active plan', async () => {
    await signInWithProfile(app);
    await expect(app.plans.withdraw('osaka')).rejects.toMatchObject({ code: 'plan_required' });
  });

  it('can be undone by saving again, without a second plan', async () => {
    await signInWithProfile(app);
    const { id } = await app.plans.save('osaka', planInput());
    await app.plans.withdraw('osaka');
    expect(await app.plans.save('osaka', planInput())).toMatchObject({ id, status: 'active' });
    expect(await app.db.read((db) => db.plans)).toHaveLength(1);
  });
});

describe('trips', () => {
  it('sorts by start and shows the group and open requests of each concert', async () => {
    const me = await signInWithProfile(app);
    await app.plans.save('festival', planInput());
    await app.plans.save('osaka', planInput());
    await app.db.write((db) => {
      db.memberships.push(
        membership('mine', 'g-maya', me.id, 'member', NOW),
        membership('asked', 'g-ines', me.id, 'requested', NOW),
      );
    });
    const [first, second, ...rest] = await app.plans.listTrips();
    expect(rest).toEqual([]);
    expect(first).toMatchObject({ concert: { id: 'osaka' }, group: { id: 'g-maya', viewer: { kind: 'member' } }, openRequests: [] });
    expect(second).toMatchObject({ concert: { id: 'festival' }, group: null, openRequests: [{ id: 'g-ines', viewer: { kind: 'requested' } }] });
  });

  it('keeps a concert that was cancelled later, and lets the person withdraw', async () => {
    await signInWithProfile(app);
    await app.plans.save('osaka', planInput());
    await app.db.write((db) => { db.concerts.find((c) => c.id === 'osaka')!.status = 'cancelled'; });
    expect(await app.plans.listTrips()).toMatchObject([{ concert: { id: 'osaka', joinable: { ok: false, reason: 'cancelled' } } }]);
    await app.plans.withdraw('osaka');
    expect(await app.plans.listTrips()).toEqual([]);
  });

  it('does not show other people’s plans', async () => {
    await signInWithProfile(app);
    await app.db.write((db) => {
      db.plans.push({ ...planInput(), id: 'theirs', userId: 'maya', concertId: 'osaka', status: 'active', createdAt: NOW, updatedAt: NOW });
    });
    expect(await app.plans.listTrips()).toEqual([]);
    expect(await app.plans.getMine('osaka')).toBeNull();
  });
});
