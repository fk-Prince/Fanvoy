import { FAN_CONCERTS } from '@/config/concerts';
import { concertInputSchema, type Artist, type Concert, type ConcertInput, type Venue } from '@/domain/models';
import { kmBetween, timeZoneAt } from '@/domain/places';
import { plain } from '@/domain/text';
import { addDays, dateInZone, localToday, zonedToUtc } from '@/domain/time';

import { ServiceError, type ConcertService } from '../types';
import { writeAsViewer } from './auth';
import { newId, nowIso, stamps, type Database } from './db';
import { dropUnused } from './unused';
import { concertView, fanStanding } from './views';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const same = (a: string, b: string) => plain(a).trim() === plain(b).trim();

type Checked = ConcertInput & { startsAt: string; endsAt: string; timeZone: string };

function check(input: ConcertInput): Checked {
  const parsed = concertInputSchema.safeParse(input);
  if (!parsed.success) throw new ServiceError('invalid');
  const timeZone = timeZoneAt(parsed.data.pin);
  const startsAt = zonedToUtc(parsed.data.date, parsed.data.time, timeZone);
  if (Date.parse(startsAt) <= Date.now() || parsed.data.date > addDays(localToday(), FAN_CONCERTS.furthestDays)) throw new ServiceError('invalid');
  return { ...parsed.data, timeZone, startsAt, endsAt: new Date(Date.parse(startsAt) + FAN_CONCERTS.assumedHours * HOUR_MS).toISOString() };
}

/** Includes concerts under review, so that a reported one cannot simply be added again. */
function findSame(db: Database, input: Checked, exceptId?: string): Concert | undefined {
  return db.concerts.find((concert) => {
    if (concert.id === exceptId) return false;
    const venue = db.venues.find((v) => v.id === concert.venueId)!;
    const names = concert.artistIds.map((id) => db.artists.find((a) => a.id === id)!.name);
    return dateInZone(concert.startsAt, venue.timeZone) === input.date
      && (names.some((name) => same(name, input.artist)) || same(concert.title ?? names.join(' and '), input.artist))
      && (same(venue.city, input.city) || kmBetween(venue, input.pin) <= FAN_CONCERTS.sameShowWithinKm);
  });
}

function artistNamed(db: Database, name: string): Artist {
  const known = db.artists.find((a) => same(a.name, name));
  if (known) return known;
  const artist: Artist = { id: newId(), name, genres: [], ...stamps() };
  db.artists.push(artist);
  return artist;
}

const venueFields = ({ venue, city, country, timeZone, pin }: Checked) => ({ name: venue, city, country, timeZone, ...pin });

export const fanConcerts: Pick<ConcertService, 'add' | 'update'> = {
  add: (input) => writeAsViewer((db, viewerId) => {
    const details = check(input);
    const known = findSame(db, details);
    if (known) return { concert: concertView(db, known.id), isNew: false };

    const recent = db.concerts.filter((c) => c.addedBy === viewerId && Date.parse(c.createdAt) > Date.now() - DAY_MS);
    if (recent.length >= FAN_CONCERTS.maximumPerDay) throw new ServiceError('too_many_concerts');

    const venue: Venue = { id: newId(), ...venueFields(details), ...stamps() };
    db.venues.push(venue);
    const concert: Concert = {
      id: newId(), title: null, artistIds: [artistNamed(db, details.artist).id], venueId: venue.id,
      startsAt: details.startsAt, endsAt: details.endsAt, status: 'scheduled', kind: 'single', officialUrl: details.officialUrl,
      addedBy: viewerId, checked: false, ...stamps(),
    };
    db.concerts.push(concert);
    return { concert: concertView(db, concert.id), isNew: true };
  }),

  update: (concertId, input) => writeAsViewer((db, viewerId) => {
    const concert = db.concerts.find((c) => c.id === concertId);
    if (!concert) throw new ServiceError('not_found');
    const standing = fanStanding(db, concert, viewerId);
    if (standing === null) throw new ServiceError('not_allowed');
    if (standing === 'locked') throw new ServiceError('concert_locked');
    const details = check(input);
    if (findSame(db, details, concertId)) throw new ServiceError('concert_exists');

    const before = concert.artistIds;
    concert.artistIds = [artistNamed(db, details.artist).id];
    Object.assign(concert, { startsAt: details.startsAt, endsAt: details.endsAt, officialUrl: details.officialUrl, updatedAt: nowIso() });
    Object.assign(db.venues.find((v) => v.id === concert.venueId)!, venueFields(details), { updatedAt: nowIso() });
    dropUnused(db, before);
    return concertView(db, concertId);
  }),
};
