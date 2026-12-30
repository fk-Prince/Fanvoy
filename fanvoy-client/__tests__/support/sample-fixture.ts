import type { Concert, Group, Membership, PlanInput, ProfileInput, User } from '@/domain/models';
import type { Database } from '@/services/sample/db';

/** A small valid database and a way to restart the app, shared by the account, concert and plan service tests. */

export const NOW = '2027-03-10T12:00:00.000Z';
export const TODAY = '2027-03-10';
const stamps = { createdAt: '2027-03-01T00:00:00.000Z', updatedAt: '2027-03-01T00:00:00.000Z' };

const fan = (id: string, more: Partial<User> = {}): User => ({
  id, displayName: id, birthDate: '1995-05-05', homeCity: 'Osaka', homeCountry: 'JP', languages: ['ja'], photoUri: null,
  bio: '', style: null, favoriteArtistIds: ['luna'], gender: 'woman', verification: 'none', ...stamps, ...more,
});

const show = (id: string, venueId: string, startsAt: string, endsAt: string, more: Partial<Concert> = {}): Concert => ({
  id, title: null, artistIds: ['luna'], venueId, startsAt, endsAt, status: 'scheduled', kind: 'single',
  officialUrl: 'https://example.com/show', addedBy: null, checked: true, ...stamps, ...more,
});

const group = (id: string, concertId: string, organizerId: string): Group => ({
  id, concertId, name: `Group ${id}`, organizerId, maximumMembers: 4, status: 'forming', ...stamps,
});

export const membership = (id: string, groupId: string, userId: string, status: Membership['status'], at: string): Membership => ({
  id, groupId, userId, status, note: '', history: [{ status, at }], createdAt: at, updatedAt: at,
});

export function createSeed(): Database {
  return {
    version: 1,
    seededOn: TODAY,
    accountUserId: null,
    users: [fan('maya', { photoUri: 'file:///maya.jpg' }), fan('leo', { gender: 'man' }), fan('ines')],
    artists: [
      { id: 'luna', name: 'Łuna Véga', genres: ['pop'], ...stamps },
      { id: 'tide', name: 'Glass Tide', genres: ['rock'], ...stamps },
    ],
    venues: [
      { id: 'dome', name: 'Harbour Dome', city: 'Osaka', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 34, longitude: 135, ...stamps },
      { id: 'park', name: 'Stora Parken', city: 'Malmö', country: 'SE', timeZone: 'Europe/Stockholm', latitude: 55, longitude: 13, ...stamps },
      { id: 'bowl', name: 'Canyon Bowl', city: 'Los Angeles', country: 'US', timeZone: 'America/Los_Angeles', latitude: 34, longitude: -118, ...stamps },
    ],
    concerts: [
      // Listed out of order on purpose.
      show('festival', 'park', '2027-06-04T10:00:00.000Z', '2027-06-06T22:00:00.000Z', { title: 'Été Festival', kind: 'festival', artistIds: ['luna', 'tide'] }),
      show('osaka', 'dome', '2027-04-10T10:00:00.000Z', '2027-04-10T13:00:00.000Z', { artistIds: ['luna', 'tide'] }),
      // 20:00 on 1 May in Los Angeles, which is already 2 May in UTC.
      show('angeles', 'bowl', '2027-05-02T03:00:00.000Z', '2027-05-02T07:30:00.000Z', { artistIds: ['tide'] }),
      show('cancelled', 'dome', '2027-04-20T10:00:00.000Z', '2027-04-20T13:00:00.000Z', { status: 'cancelled' }),
      show('postponed', 'dome', '2027-07-01T10:00:00.000Z', '2027-07-01T13:00:00.000Z', { status: 'postponed' }),
      show('past', 'bowl', '2027-03-01T03:00:00.000Z', '2027-03-01T06:00:00.000Z'),
      show('finished', 'bowl', '2027-08-01T03:00:00.000Z', '2027-08-01T06:00:00.000Z', { status: 'finished' }),
    ],
    plans: [],
    groups: [group('g-maya', 'osaka', 'maya'), group('g-leo', 'osaka', 'leo'), group('g-ines', 'festival', 'ines')],
    memberships: [
      membership('m-maya', 'g-maya', 'maya', 'member', stamps.createdAt),
      membership('m-leo', 'g-leo', 'leo', 'member', stamps.createdAt),
      membership('m-ines', 'g-ines', 'ines', 'member', stamps.createdAt),
    ],
    messages: [], reactions: [], meetingPoints: [], blocks: [], reports: [], lastRead: {},
    settings: {
      language: 'system', currency: 'EUR',
      notifications: { requests: true, messages: true, concertChanges: true },
      privacy: { showHomeCity: true, showPhoto: true, showFavoriteArtists: true },
    },
  };
}

export const profileInput = (more: Partial<ProfileInput> = {}): ProfileInput => ({
  displayName: 'Sam', birthDate: '1990-01-01', homeCity: 'Kyoto', homeCountry: 'JP', languages: ['en'],
  photoUri: 'file:///sam.jpg', bio: 'Hello', style: 'front', favoriteArtistIds: ['luna'], gender: 'nonbinary', ...more,
});

export const planInput = (more: Partial<PlanInput> = {}): PlanInput => ({
  ticketStatus: 'have', ticketSection: 'Floor', originCity: 'Kyoto', originCountry: 'JP',
  arrivalDate: '2027-04-09', departureDate: '2027-04-11', budget: { minor: 50_000, currency: 'JPY' },
  needs: ['company'], room: null, ageRange: { min: 18, max: 44 }, ...more,
});

const load = () => ({
  ...jest.requireActual<typeof import('@/services/sample/auth')>('@/services/sample/auth'),
  ...jest.requireActual<typeof import('@/services/sample/profile')>('@/services/sample/profile'),
  ...jest.requireActual<typeof import('@/services/sample/concerts')>('@/services/sample/concerts'),
  ...jest.requireActual<typeof import('@/services/sample/plans')>('@/services/sample/plans'),
  ...jest.requireActual<typeof import('@/services/sample/safety')>('@/services/sample/safety'),
  views: jest.requireActual<typeof import('@/services/sample/views')>('@/services/sample/views'),
  groups: jest.requireActual<typeof import('@/services/sample/groups')>('@/services/sample/groups').groups,
  db: jest.requireActual<typeof import('@/services/sample/db')>('@/services/sample/db'),
});
export type App = ReturnType<typeof load>;

type Storage = typeof import('@react-native-async-storage/async-storage');
type Secure = typeof import('expo-secure-store');

/** Loads every module again, as a new launch would, while the device's storage keeps its contents. */
export function restartApp(): App {
  const storage = jest.requireMock<Storage>('@react-native-async-storage/async-storage');
  const secure = jest.requireMock<Secure>('expo-secure-store');
  const crypto = jest.requireMock<object>('expo-crypto');
  jest.resetModules();
  jest.doMock('@react-native-async-storage/async-storage', () => storage);
  jest.doMock('expo-secure-store', () => secure);
  jest.doMock('expo-crypto', () => crypto);
  return load();
}

/** A new install at a fixed moment. */
export async function installApp(): Promise<App> {
  // Only the clock is fixed; real timers keep promises and Jest itself working as usual.
  jest.useFakeTimers({
    now: new Date(NOW),
    doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  });
  await jest.requireMock<Storage>('@react-native-async-storage/async-storage').default.clear();
  await jest.requireMock<Secure>('expo-secure-store').deleteItemAsync('fanvoy.session');
  return restartApp();
}

export async function signInWithProfile(app: App, more: Partial<ProfileInput> = {}): Promise<User> {
  await app.auth.logIn({ email: 'sam@example.com', password: 'made up' });
  return app.profile.saveMine(profileInput(more));
}
