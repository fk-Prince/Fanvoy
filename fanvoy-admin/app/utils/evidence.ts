import type { Evidence, Report, ReportType } from '#shared/types/admin-api';

export interface Fact { label: string; text: string; hint?: string; /** What somebody typed: its direction can be another one. */ isWritten?: boolean }

/** "Sunday 14 February 2027, 20:00" for "2027-02-14 20:00", the time at the venue. It must not move with the zone of this browser. */
export function localTimeText(local: string): string {
  const date = new Date(`${local.replace(' ', 'T')}:00Z`);
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(local) || Number.isNaN(date.getTime())) return local;
  return `${date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}, ${local.slice(11)}`;
}

/** What stood there at the moment of the report, without the chat. `name` is what it is called now: an old name is only news when it was another one. */
export function factsOf(evidence: Evidence, type: ReportType, name: string | null): Fact[] {
  const t = texts.reports.one.facts, facts: Fact[] = [];
  const add = (label: string, text: string | number | null, more: Partial<Fact> = {}) => { if (text !== null && text !== '') facts.push({ label, text: String(text), ...more }); };
  const place = placeText(evidence.city, evidence.country);

  if (name !== null) {
    const then = type === 'group' ? evidence.groupName : type === 'concert' ? evidence.concert : evidence.name;
    if (then !== name) add(t.nameThen, then, { isWritten: true });
  } else if (type === 'group' || type === 'concert') {
    add(t.nameThen, type === 'group' ? evidence.groupName : evidence.concert, { isWritten: true });
  }
  if (type === 'user') add(t.about, evidence.about ?? (evidence.isErased ? null : t.noAbout), { isWritten: evidence.about !== null });
  add(t.age, evidence.age, { hint: t.ageHint });
  if (type === 'user') add(t.home, place);
  if (type === 'group') add(t.concert, evidence.concert);
  add(t.organizer, evidence.organizer, { isWritten: true });
  add(t.members, evidence.members);
  if (type === 'concert') add(t.place, [evidence.venue, place].filter(Boolean).join(', '));
  add(t.startsAt, evidence.startsAt && localTimeText(evidence.startsAt));
  add(t.link, evidence.link, { hint: t.linkHint });
  return facts;
}

/** Whether two reports show exactly the same, so that it need not be read twice. */
export function isSameEvidence(one: Report | undefined, other: Report): boolean {
  if (!one?.evidence || !other.evidence) return false;
  const all = ({ evidence, media }: Report) => JSON.stringify([evidence, media]);
  return all(one) === all(other);
}
