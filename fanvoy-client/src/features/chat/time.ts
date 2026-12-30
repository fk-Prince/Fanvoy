import { getCalendars } from 'expo-localization';

import { addDays, dateInZone, formatDate, zoneTime } from '@/domain/time';

/** The time zone this device is set to. */
export const deviceZone = (): string =>
  getCalendars()[0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Hour and minute of an instant on a clock in the given zone. */
export function clockInZone(instant: string, timeZone: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' })
    .formatToParts(new Date(instant));
  const part = (name: string) => Number(parts.find((p) => p.type === name)?.value);
  return { hour: part('hour') % 24, minute: part('minute') };
}

/** Relative position of a calendar date, for "Today" and "Yesterday". */
export function dayKind(date: string, today: string): 'today' | 'yesterday' | 'other' {
  if (date === today) return 'today';
  return date === addDays(today, -1) ? 'yesterday' : 'other';
}

/** "14 Mar", with the year only when it is not this one. */
export const shortDate = (date: string, today: string, locale: string, weekday?: 'short') =>
  formatDate(date, locale, {
    weekday, day: 'numeric', month: 'short', year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  });

/** Time for a message from today, date for an older one. */
export function listTime(instant: string, today: string, locale: string): string {
  const zone = deviceZone();
  const date = dateInZone(instant, zone);
  return date === today ? zoneTime(instant, zone, locale) : shortDate(date, today, locale);
}
