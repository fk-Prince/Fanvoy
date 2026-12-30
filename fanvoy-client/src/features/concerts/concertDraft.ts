import { FAN_CONCERTS } from '@/config/concerts';
import { concertInputSchema, type ConcertInput, type ConcertView, type FoundPlace, type Pin } from '@/domain/models';
import { leadsElsewhere } from '@/domain/outsideAddress';
import { timeZoneAt } from '@/domain/places';
import { addDays, dateInZone, localToday, zonedToUtc } from '@/domain/time';
import { clockInZone } from '@/features/chat/time';
import i18n from '@/i18n';

/** The form while it is being filled in. Unanswered questions are empty text or null. */
export type Draft = {
  artist: string;
  pin: Pin | null;
  venue: string;
  city: string;
  country: string | null;
  date: string | null;
  time: ConcertInput['time'] | null;
  officialUrl: string;
};

/** In the order they appear on screen, so the first error is the topmost one. */
export const FIELDS = ['artist', 'pin', 'venue', 'city', 'country', 'date', 'time', 'officialUrl'] as const;
export type Field = (typeof FIELDS)[number];
export type FieldProblem =
  | 'artist' | 'pin' | 'venue' | 'city' | 'address' | 'country' | 'date' | 'datePast' | 'dateFar' | 'time' | 'timePassed' | 'link' | 'linkWrong' | 'linkRefused';
export type FieldErrors = Partial<Record<Field, FieldProblem>>;

/** Answers that anyone can read, so they must not lead to a page or an account elsewhere. */
const NAMES = ['artist', 'venue', 'city'] as const;
export const NAME_LENGTH = 80;
export const emptyDraft: Draft = { artist: '', pin: null, venue: '', city: '', country: null, date: null, time: null, officialUrl: '' };

export function draftOf({ name, artists, venue, startsAt, officialUrl }: ConcertView): Draft {
  return {
    artist: artists[0]?.name ?? name,
    pin: { latitude: venue.latitude, longitude: venue.longitude },
    venue: venue.name,
    city: venue.city,
    country: venue.country,
    date: dateInZone(startsAt, venue.timeZone),
    time: clockInZone(startsAt, venue.timeZone),
    officialUrl: officialUrl ?? '',
  };
}

/** What the map knew about a spot, as it went into the form. */
export type Filled = Pick<Draft, 'venue' | 'city' | 'country'>;

/**
 * Starts the empty fields with what the map knows. What someone wrote is never replaced, only what the map itself
 * filled in, and only once the pin moves to another city.
 */
export function movePin(draft: Draft, filled: Filled | null, pin: Pin, place: FoundPlace | null): { draft: Draft; filled: Filled | null } {
  if (!place) return { draft: { ...draft, pin }, filled };
  const next: Filled = { venue: place.name.slice(0, NAME_LENGTH), city: (place.city ?? '').slice(0, NAME_LENGTH), country: place.country };
  const elsewhere = filled !== null && (next.city !== filled.city || next.country !== filled.country);
  const open = (field: keyof Filled) => !draft[field]?.trim() || (elsewhere && draft[field] === filled[field]);
  return {
    draft: {
      ...draft, pin,
      venue: open('venue') ? next.venue : draft.venue,
      city: open('city') ? next.city : draft.city,
      country: open('country') ? next.country : draft.country,
    },
    filled: filled && !elsewhere ? filled : next,
  };
}

/** First and last day that can be chosen. Today is the venue's, once it is known where that is. */
export const dateLimits = (pin: Pin | null) => ({
  first: pin ? dateInZone(Date.now(), timeZoneAt(pin)) : localToday(),
  last: addDays(localToday(), FAN_CONCERTS.furthestDays),
});

/** "Japan Standard Time", in the app's own language. Summer time has its own name, so the day matters. */
export function zoneName({ date, time }: Pick<Draft, 'date' | 'time'>, pin: Pin, locale: string): string {
  const timeZone = timeZoneAt(pin);
  const day = date ?? dateInZone(Date.now(), timeZone);
  const instant = zonedToUtc(day, time ?? { hour: 20, minute: 0 }, timeZone);
  const parts = new Intl.DateTimeFormat([i18n.language, locale], { timeZone, timeZoneName: 'long' }).formatToParts(new Date(instant));
  return parts.find((part) => part.type === 'timeZoneName')?.value ?? timeZone;
}

/** People rarely type the start of an address. One that is there stays, so that an unsafe one is noticed. */
const fullAddress = (text: string) => {
  const address = text.trim();
  return !address || /^[a-z][a-z\d+.-]*:\/\//i.test(address) ? address : `https://${address}`;
};

export function checkDraft(draft: Draft): { input: ConcertInput; errors: null } | { input: null; errors: FieldErrors } {
  const result = concertInputSchema.safeParse({ ...draft, officialUrl: fullAddress(draft.officialUrl) });
  const errors: FieldErrors = {};
  for (const issue of result.error?.issues ?? []) {
    const field = FIELDS.find((name) => name === issue.path[0]);
    if (field) errors[field] ??= field === 'officialUrl' ? (draft.officialUrl.trim() ? 'linkWrong' : 'link') : field;
  }
  for (const field of NAMES) if (leadsElsewhere(draft[field].trim())) errors[field] ??= 'address';
  const { pin, date, time } = draft;
  const { first, last } = dateLimits(pin);
  if (date && date < first) errors.date ??= 'datePast';
  else if (date && date > last) errors.date ??= 'dateFar';
  else if (pin && date && time && Date.parse(zonedToUtc(date, time, timeZoneAt(pin))) <= Date.now()) errors.time ??= 'timePassed';
  return result.success && Object.keys(errors).length === 0 ? { input: result.data, errors: null } : { input: null, errors };
}

/**
 * Whether a draft that passed `checkDraft` can only be refused for its link. The server also refuses unseen characters
 * in names, names that grow too long when compared, and a date its own clock finds wrong, so those must be out of question.
 */
export function onlyLinkInDoubt(draft: Draft): boolean {
  const { first, last } = dateLimits(draft.pin);
  return NAMES.every((field) => /^[\p{L}\p{M}\p{N}\p{P}\p{S} ]*$/u.test(draft[field]) && !/[\u115F\u1160\u2800\u3164\uFFA0]/.test(draft[field]))
    && NAMES.every((field) => /[\p{L}\p{N}]/u.test(draft[field])) && draft.artist.normalize('NFKD').length <= NAME_LENGTH
    && draft.date !== null && draft.date > addDays(first, 1) && draft.date < last;
}
