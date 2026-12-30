import type { Concert, ConcertFilter, ConcertView } from '@/domain/models';
import { plain } from '@/domain/text';
import { dateInZone } from '@/domain/time';

import type { ConcertService } from '../types';
import { read, type Database } from './db';
import { fanConcerts } from './fanConcerts';
import { concertView } from './views';

const isPast = (concert: Concert, now: number) => concert.status === 'finished' || Date.parse(concert.endsAt) <= now;

/** Cancelled and postponed shows stay in, so that people find out. Reported ones wait outside until they are checked. */
function upcoming(db: Database): ConcertView[] {
  const now = Date.now();
  return db.concerts
    .filter((c) => !isPast(c, now))
    .map((c) => concertView(db, c.id, now))
    .filter((c) => c.joinable.ok || c.joinable.reason !== 'checking')
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || (a.id < b.id ? -1 : 1));
}

function matchesWords(concert: ConcertView, words: string[]): boolean {
  const text = plain([concert.name, ...concert.artists.map((a) => a.name), concert.venue.name, concert.venue.city].join('\n'));
  return words.every((word) => text.includes(word));
}

function matchesPlace({ venue }: ConcertView, place: ConcertFilter['place']): boolean {
  if (!place) return true;
  return place.type === 'city' ? plain(venue.city) === plain(place.value) : venue.country === place.value.toUpperCase();
}

/** Compares calendar dates at the venue, which is what a poster or ticket shows. */
function matchesDates(concert: ConcertView, from: string | null, to: string | null): boolean {
  const { timeZone } = concert.venue;
  const first = dateInZone(concert.startsAt, timeZone);
  // A single show belongs to the day it starts, even if it ends after midnight. A festival ending exactly at
  // midnight does not reach the next day.
  const last = concert.kind === 'festival' ? dateInZone(Date.parse(concert.endsAt) - 1, timeZone) : first;
  return (!from || last >= from) && (!to || first <= to);
}

const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));

export const concerts: ConcertService = {
  search: (filter) => read((db) => {
    const words = plain(filter.query).split(/\s+/).filter(Boolean);
    return upcoming(db).filter((c) => matchesWords(c, words)
      && matchesPlace(c, filter.place)
      && matchesDates(c, filter.from, filter.to)
      && (!filter.kind || c.kind === filter.kind));
  }),
  get: (concertId) => read((db) => concertView(db, concertId)),
  places: () => read((db) => {
    const venues = upcoming(db).map((c) => c.venue);
    return { cities: unique(venues.map((v) => v.city)), countries: unique(venues.map((v) => v.country)) };
  }),
  ...fanConcerts,
};
