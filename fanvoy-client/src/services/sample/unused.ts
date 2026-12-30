import type { Database } from './db';

/** Rows made only for a concert that is gone or changed. */
export function dropUnused(db: Database, artistIds: readonly string[], venueId?: string): void {
  const unused = (id: string) => !db.concerts.some((c) => c.artistIds.includes(id)) && !db.users.some((u) => u.favoriteArtistIds.includes(id));
  db.artists = db.artists.filter((a) => !artistIds.includes(a.id) || !unused(a.id));
  if (venueId && !db.concerts.some((c) => c.venueId === venueId)) db.venues = db.venues.filter((v) => v.id !== venueId);
}
