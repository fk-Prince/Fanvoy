import { getCalendars } from 'expo-localization';
import { useTranslation } from 'react-i18next';

import type { ConcertView } from '@/domain/models';
import { dateInZone, formatInZone, sameClock, venueDate, zoneTime } from '@/domain/time';
import { useLocale } from '@/i18n';

export type ConcertState = 'cancelled' | 'past' | 'checking' | 'postponed' | 'unchecked' | null;

/** The one thing to know first. A concert in another state can also be unchecked. */
export function concertState(concert: ConcertView): ConcertState {
  if (!concert.joinable.ok) return concert.joinable.reason;
  if (concert.status === 'postponed') return 'postponed';
  return concert.unchecked ? 'unchecked' : null;
}

/** A night that ends after midnight still belongs to the day it started. */
const LATE_NIGHT_MS = 6 * 60 * 60 * 1000;

const deviceZone = (): string =>
  getCalendars()[0]?.timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Dates and times of a concert as text: the venue's clock first, and the user's own only when it differs. */
export function useConcertText(concert: ConcertView) {
  const { t } = useTranslation('concerts');
  const locale = useLocale();
  const { startsAt, endsAt, venue } = concert;
  const zone = venue.timeZone;

  const startDate = venueDate(startsAt, zone, locale);
  const time = zoneTime(startsAt, zone, locale);
  const lastNight = new Date(new Date(endsAt).getTime() - LATE_NIGHT_MS).toISOString();
  const firstDay = dateInZone(startsAt, zone);
  const lastDay = dateInZone(lastNight, zone);
  const isSpan = concert.kind === 'festival' && lastDay > firstDay;

  const date = isSpan
    ? t('dateSpan', {
      start: firstDay.slice(0, 4) === lastDay.slice(0, 4)
        ? formatInZone(startsAt, zone, locale, { weekday: 'short', day: 'numeric', month: 'short' })
        : startDate,
      end: venueDate(lastNight, zone, locale),
    })
    : startDate;

  const own = deviceZone();
  const ownTime = sameClock(startsAt, zone, own)
    ? null
    : { date: venueDate(startsAt, own, locale), time: zoneTime(startsAt, own, locale) };

  return { date, time, isSpan, when: isSpan ? date : t('dateAndTime', { date, time }), ownTime };
}
