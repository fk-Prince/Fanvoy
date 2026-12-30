import type { Concert, Group, Membership, Message, Plan, User } from '@/domain/models';
import { addDays } from '@/domain/time';
import { write, type Database } from '@/services/sample/db';

/** A small world for the chat and safety tests. The viewer is `u-me` unless a test signs in as someone else. */

const at = (day: number, hour = 12) => `2026-01-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;
const row = { createdAt: at(1), updatedAt: at(1) };

const user = (id: string, displayName: string, birthDate = '1996-05-05'): User => ({
  id, displayName, birthDate, homeCity: 'Osaka', homeCountry: 'JP', languages: ['en'], photoUri: null, bio: '',
  style: 'crowd', favoriteArtistIds: ['a-1'], gender: null, verification: 'none', ...row,
});

const group = (id: string, concertId: string, organizerId: string, status: Group['status'], maximumMembers = 4): Group => ({
  id, concertId, name: `Group ${id}`, organizerId, maximumMembers, status, ...row,
});

export const membership = (
  groupId: string, userId: string, status: Membership['status'] = 'member', since = at(1),
): Membership => ({
  id: `${groupId}/${userId}`, groupId, userId, status, note: '', history: [{ status, at: since }], createdAt: since, updatedAt: since,
});

export const message = (id: string, groupId: string, senderId: string, sentAt: string): Message => ({
  id, groupId, senderId, text: `Text of ${id}`, media: null, sentAt, pinnedAt: null, status: 'sent', ...row,
});

export function createFixture(today: string): Database {
  const concert = (id: string, status: Concert['status'] = 'scheduled'): Concert => ({
    id, title: `Show ${id}`, artistIds: ['a-1'], venueId: 'v-1', status, kind: 'single', officialUrl: 'https://example.com', addedBy: null, checked: true,
    startsAt: `${addDays(today, 30)}T10:00:00.000Z`, endsAt: `${addDays(today, 30)}T13:00:00.000Z`, ...row,
  });
  const plan = (userId: string, concertId: string, ageRange = { min: 18, max: 99 }): Plan => ({
    id: `${userId}/${concertId}`, userId, concertId, status: 'active', ticketStatus: 'have', ticketSection: null,
    originCity: 'Osaka', originCountry: 'JP', arrivalDate: addDays(today, 30), departureDate: addDays(today, 31),
    budget: null, needs: ['company'], room: null, ageRange, ...row,
  });

  return {
    version: 1,
    seededOn: today,
    accountUserId: 'u-me',
    users: [
      user('u-me', 'Me'), user('u-ana', 'Ana'), user('u-ben', 'Ben'), user('u-dee', 'Dee'), user('u-eli', 'Eli'),
      user('u-fay', 'Fay'), user('u-old', 'Olga', '1950-01-01'),
    ],
    artists: [{ id: 'a-1', name: 'Paper Lanterns', genres: ['pop'], ...row }],
    venues: [{
      id: 'v-1', name: 'Harbor Hall', city: 'Osaka', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 34.7, longitude: 135.5, ...row,
    }],
    concerts: [concert('c-shared'), concert('c-cancelled', 'cancelled'), concert('c-mine'), concert('c-match')],
    plans: [
      plan('u-me', 'c-shared'), plan('u-ana', 'c-shared'), plan('u-ben', 'c-shared'),
      plan('u-me', 'c-mine', { min: 20, max: 60 }), plan('u-dee', 'c-mine'),
      // Fay is planning for this concert too, but only with people over 80.
      plan('u-fay', 'c-mine', { min: 80, max: 99 }),
      plan('u-me', 'c-match'), plan('u-dee', 'c-match'), plan('u-eli', 'c-match'),
    ],
    groups: [
      group('g-shared', 'c-shared', 'u-ana', 'open'), group('g-cancelled', 'c-cancelled', 'u-ana', 'forming'),
      group('g-mine', 'c-mine', 'u-me', 'forming'), group('g-busy', 'c-mine', 'u-dee', 'forming'),
      group('g-match', 'c-match', 'u-dee', 'forming'),
    ],
    memberships: [
      // The viewer joined on the 10th, after the first message.
      membership('g-shared', 'u-ana'), membership('g-shared', 'u-ben', 'member', at(2)), membership('g-shared', 'u-me', 'member', at(10)),
      membership('g-cancelled', 'u-ana'), membership('g-cancelled', 'u-me'),
      membership('g-mine', 'u-me'), membership('g-mine', 'u-ben', 'removed'),
      membership('g-busy', 'u-dee'),
      membership('g-match', 'u-dee'), membership('g-match', 'u-eli', 'member', at(2)),
    ],
    messages: [
      // Out of order on purpose; m-3a and m-3b share a time.
      message('m-4', 'g-shared', 'u-me', at(13)), message('m-1', 'g-shared', 'u-ana', at(5)),
      message('m-3b', 'g-shared', 'u-ben', at(12)), message('m-3a', 'g-shared', 'u-ana', at(12)),
      message('m-2', 'g-shared', 'u-ben', at(11)),
      message('m-cancelled', 'g-cancelled', 'u-ana', at(20)),
    ],
    reactions: [],
    meetingPoints: [],
    blocks: [],
    reports: [],
    lastRead: {},
    settings: {
      language: 'system', currency: 'JPY',
      notifications: { requests: true, messages: true, concertChanges: true },
      privacy: { showHomeCity: true, showPhoto: true, showFavoriteArtists: true },
    },
  };
}

/** Changes the stored data directly, for situations the services would not allow or that need another person. */
export const edit = (change: (db: Database) => void) => write(change, { quiet: true });

/** Looks at the app through someone else's eyes. */
export const viewAs = (userId: string | null) => edit((db) => { db.accountUserId = userId; });
