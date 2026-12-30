import { MINIMUM_AGE } from '@/config/matching';
import { profileInputSchema, type ProfileInput, type User } from '@/domain/models';
import { ageOn, localToday } from '@/domain/time';

import { ServiceError, type ProfileService } from '../types';
import { inTurn, readAsViewer, requireSessionUserId, writeAsViewer } from './auth';
import { isBlocked, nowIso, read, stamps, write, type Database } from './db';
import { publicUser } from './views';

function userRow(db: Database, userId: string): User {
  const user = db.users.find((u) => u.id === userId);
  if (!user) throw new ServiceError('not_found');
  return user;
}

async function getMine(): Promise<User | null> {
  await requireSessionUserId();
  return read((db) => (db.accountUserId ? userRow(db, db.accountUserId) : null));
}

async function saveMine(input: ProfileInput): Promise<User> {
  const userId = await requireSessionUserId();
  const parsed = profileInputSchema.safeParse(input);
  if (!parsed.success) throw new ServiceError('invalid');
  // Checked before anything is written, so a person under 18 leaves no trace. The same check runs on every edit.
  if (ageOn(parsed.data.birthDate, localToday()) < MINIMUM_AGE) throw new ServiceError('underage');

  return write((db) => {
    const fields = {
      ...parsed.data,
      languages: [...new Set(parsed.data.languages)],
      favoriteArtistIds: [...new Set(parsed.data.favoriteArtistIds)].filter((id) => db.artists.some((a) => a.id === id)),
    };
    db.accountUserId = userId;
    const existing = db.users.find((u) => u.id === userId);
    if (existing) return Object.assign(existing, fields, { updatedAt: nowIso() });
    const user: User = { id: userId, ...fields, verification: 'none', ...stamps() };
    db.users.push(user);
    return user;
  });
}

export const profile: ProfileService = {
  getMine,
  // In turn with signing out and deleting, or a late save could bring the account back afterwards.
  saveMine: (input) => inTurn(() => saveMine(input)),
  refuseUnderage: async () => false,
  getPublic: (userId) => readAsViewer((db, viewerId) => {
    if (isBlocked(db, viewerId, userId)) throw new ServiceError('not_found');
    return publicUser(db, userId);
  }),
  /** Names that only come from concerts nobody has checked stay out of everyone's choices. */
  listArtists: () => read((db) => db.artists
    .filter((a) => {
      const shows = db.concerts.filter((c) => c.artistIds.includes(a.id));
      return shows.length === 0 || shows.some((c) => c.checked);
    })
    .sort((a, b) => a.name.localeCompare(b.name))),
  startVerification: async () => { throw new ServiceError('method_unavailable'); },
  runDemoVerification: () => writeAsViewer((db, userId) =>
    Object.assign(userRow(db, userId), { verification: 'demo' as const, updatedAt: nowIso() })),
};
