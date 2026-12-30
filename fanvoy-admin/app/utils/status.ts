import type { ConcertItem, GroupStatus, MembershipStatus, PersonStatus, ReportItem, ReportStatus } from '#shared/types/admin-api';
import type { StatusLook } from '~/components/StatusWord.vue';

/** One look for each state, the same on every page: `<StatusWord v-bind="lookOf.person(person.status)" />` */
const report: Record<ReportStatus, Omit<StatusLook, 'word'>> = {
  received: { icon: 'flag', tone: 'new' },
  reviewing: { icon: 'eye', tone: 'warn' },
  closed: { icon: 'check', tone: 'calm' },
};
const person: Record<PersonStatus, Omit<StatusLook, 'word'>> = {
  active: { icon: 'circle-check', tone: 'good' },
  suspended: { icon: 'ban', tone: 'stop' },
  unfinished: { icon: 'hourglass', tone: 'calm' },
};
const group: Record<GroupStatus, Omit<StatusLook, 'word'>> = {
  forming: { icon: 'hourglass', tone: 'calm' },
  open: { icon: 'circle-dot', tone: 'good' },
  full: { icon: 'users', tone: 'calm' },
  closed: { icon: 'lock', tone: 'calm' },
};
const concert: Record<ConcertItem['status'], Omit<StatusLook, 'word'>> = {
  scheduled: { icon: 'circle-check', tone: 'good' },
  postponed: { icon: 'clock', tone: 'warn' },
  cancelled: { icon: 'octagon-x', tone: 'stop' },
  finished: { icon: 'check', tone: 'calm' },
};

export const lookOf = {
  report: (status: ReportStatus): StatusLook => ({ word: texts.status.report[status], ...report[status] }),
  person: (status: PersonStatus): StatusLook => ({ word: texts.status.person[status], ...person[status] }),
  group: (status: GroupStatus): StatusLook => ({ word: texts.status.group[status], ...group[status] }),
  concert: (status: ConcertItem['status']): StatusLook => ({ word: texts.status.concert[status], ...concert[status] }),
  access: (isActive: boolean): StatusLook => (isActive ? { word: texts.team.active, icon: 'circle-check', tone: 'good' } : { word: texts.team.inactive, icon: 'ban', tone: 'calm' }),
};

/** What an admin must know about a concert, the most important first. A concert that is over no longer "goes ahead". */
export function looksOfConcert(concert: Pick<ConcertItem, 'status' | 'endsAt' | 'isChecked' | 'isUnderReview' | 'removedAt'>, now: number): StatusLook[] {
  const t = texts.concerts.state;
  if (concert.removedAt) return [{ word: t.removed, icon: 'ban', tone: 'stop' }];
  const isOver = concert.status === 'finished' || (concert.status !== 'cancelled' && Date.parse(concert.endsAt) <= now);
  return [
    ...(concert.isUnderReview ? [{ word: t.paused, icon: 'triangle-alert', tone: 'warn' } as const] : []),
    ...(isOver ? [lookOf.concert('finished')] : concert.status === 'scheduled' ? [] : [lookOf.concert(concert.status)]),
    concert.isChecked ? { word: t.checked, icon: 'circle-check', tone: 'good' } : { word: t.unchecked, icon: 'circle-dot', tone: 'new' },
  ];
}

/** What somebody is in a group: "Organizer", "Member", "Left". */
export const partText = (role: 'organizer' | 'member', membership: MembershipStatus) =>
  role === 'organizer' && membership === 'member' ? texts.status.organizer : texts.status.membership[membership];

/** What a report is about, in words: "Message from Ana", "The app", "A deleted account". */
export function nameOfReport({ type, id, name }: Pick<ReportItem, 'type' | 'id' | 'name'>): string {
  if (type === 'app') return texts.reports.types.app;
  if (id.startsWith('deleted-user-')) return texts.reports.deletedPerson;
  if (name === null) return texts.reports.gone[type];
  return type === 'message' ? texts.reports.messageFrom(name) : name;
}
