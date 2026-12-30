/** Dates and times. Instants are UTC ISO strings; calendar dates are `YYYY-MM-DD`. */

export function formatInZone(instant: string, timeZone: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(new Date(instant));
}

/** "Fri, 14 Mar 2027" in the venue's zone. */
export const venueDate = (instant: string, timeZone: string, locale: string) =>
  formatInZone(instant, timeZone, locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** "19:30" or "7:30 PM", by locale, in the given zone. */
export const zoneTime = (instant: string, timeZone: string, locale: string) =>
  formatInZone(instant, timeZone, locale, { hour: 'numeric', minute: '2-digit' });

/** Calendar date of an instant as seen in a time zone. */
export function dateInZone(instant: string | number | Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(instant));
  const part = (name: string) => parts.find((p) => p.type === name)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** True when both zones show the same date and clock time at that instant. */
export function sameClock(instant: string, a: string, b: string): boolean {
  const show = (zone: string) => formatInZone(instant, zone, 'en-US', {
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  });
  return show(a) === show(b);
}

/**
 * Turns a wall-clock date and time at a venue into a UTC instant.
 * When clocks change, a skipped time moves forward by the gap, and a repeated time means its first occurrence.
 */
export function zonedToUtc(date: string, time: { hour: number; minute: number }, timeZone: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const wanted = Date.UTC(y, m - 1, d, time.hour, time.minute);
  const offsetAt = (ms: number) => {
    const p = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    }).formatToParts(new Date(ms));
    const n = (name: string) => Number(p.find((x) => x.type === name)?.value);
    return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour') % 24, n('minute')) - ms;
  };
  const day = 24 * 60 * 60 * 1000;
  const before = offsetAt(wanted - day);
  const after = offsetAt(wanted + day);
  const early = wanted - before;
  const late = wanted - after;
  const onlyLateExists = offsetAt(early) !== before && offsetAt(late) === after;
  return new Date(onlyLateExists ? late : early).toISOString();
}

/** Formats a `YYYY-MM-DD` calendar date without shifting it across zones. */
export const formatDate = (date: string, locale: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  formatInZone(`${date}T12:00:00.000Z`, 'UTC', locale, options);

export function addDays(date: string, days: number): string {
  const at = new Date(`${date}T12:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** Full years between a birth date and `today`, both `YYYY-MM-DD`. A 29 February birthday counts from 1 March. */
export function ageOn(birthDate: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) >= birthDate.slice(5) ? years : years - 1;
}

/** Today's calendar date on this device. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
