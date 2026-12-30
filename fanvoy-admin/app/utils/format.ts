/** Times are shown in the zone and the English of this browser. The server sends UTC. */
const language = () => (import.meta.client && navigator.language.startsWith('en') ? navigator.language : 'en-GB');

const cache = new Map<string, Intl.DateTimeFormat>();
function format(date: Date, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options);
  let made = cache.get(key);
  if (!made) cache.set(key, (made = new Intl.DateTimeFormat(language(), options)));
  return made.format(date);
}

const sameYear = (a: Date, b: Date) => a.getFullYear() === b.getFullYear();

/** "28 Dec, 10:12", with the year when it is another one. */
export const momentText = (at: string, now = new Date()) => {
  const date = new Date(at);
  return format(date, { day: 'numeric', month: 'short', ...(sameYear(date, now) ? {} : { year: 'numeric' }), hour: '2-digit', minute: '2-digit' });
};
/** "10:12", where the day stands beside it */
export const timeText = (at: string) => format(new Date(at), { hour: '2-digit', minute: '2-digit' });
/** "28 Dec 2026" */
export const dayText = (at: string) => format(new Date(at), { day: 'numeric', month: 'short', year: 'numeric' });
/** "Monday 28 December 2026 at 10:12:05 CET": the exact time, on hover and for screen readers. */
export const exactText = (at: string) => format(new Date(at), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
/** A day of the 30-day chart. Those are UTC days, so they must not move with the zone. */
export const utcDayText = (date: string, long = false) => format(new Date(`${date}T00:00:00Z`), { day: 'numeric', month: long ? 'long' : 'short', ...(long ? { weekday: 'long' } : {}), timeZone: 'UTC' });

/** "Wed 27 Jan 2027, 20:00" at the venue: the time that stands on the official page. `part` gives only the day or only the time. A zone this browser does not know becomes UTC, and says so. */
export function venueTimeText(at: string, timeZone: string, part?: 'day' | 'time'): string {
  const options: Intl.DateTimeFormatOptions = { ...(part !== 'time' && { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), ...(part !== 'day' && { hour: '2-digit', minute: '2-digit' }) };
  try { return format(new Date(at), { ...options, timeZone }); } catch { return `${format(new Date(at), { ...options, timeZone: 'UTC' })} UTC`; }
}

/** "2 hours ago", "in 5 days" */
export function agoText(at: string, now: number): string {
  const seconds = (Date.parse(at) - now) / 1000, size = Math.abs(seconds);
  if (size < 45) return texts.time.justNow;
  const words = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (size < 3600) return words.format(Math.round(seconds / 60), 'minute');
  if (size < 86_400) return words.format(Math.round(seconds / 3600), 'hour');
  if (size < 45 * 86_400) return words.format(Math.round(seconds / 86_400), 'day');
  return words.format(Math.round(seconds / (30.4 * 86_400)), 'month');
}

/** "48.3 GB" */
export function sizeText(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'], step = Math.min(units.length - 1, Math.floor(Math.log10(Math.max(bytes, 1)) / 3)), value = bytes / 1000 ** step;
  return `${value.toLocaleString('en', { maximumFractionDigits: value < 100 && step > 0 ? 1 : 0 })} ${units[step]}`;
}

/** "Portugal" for "PT". An unknown code stays as it is. */
export function countryText(code: string | null): string {
  if (!code) return '';
  try { return new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code; } catch { return code; }
}
export const placeText = (city: string | null, country: string | null) => [city, countryText(country)].filter(Boolean).join(', ');
