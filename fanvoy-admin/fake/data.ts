/**
 * Made-up data for development and tests. Every person, artist, concert and message here is invented.
 * The same each time it starts, but counted back from now, so that "2 hours ago" stays true.
 */
import { createHash } from 'node:crypto';
import type {
  AdminRow, ConcertItem, Decision, GroupItem, Health, Invitation, MembershipStatus, Overview, PersonItem, Report, ReportAction, ReportItem,
  ReportPerson, ReportType, Role,
} from '../shared/types/admin-api.ts';

let seed = 7;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));

export const idOf = (text: string) => {
  const h = createHash('sha256').update(text).digest('hex');
  return `0193${h.slice(0, 4)}-${h.slice(4, 8)}-7${h.slice(8, 11)}-a${h.slice(11, 14)}-${h.slice(14, 26)}`;
};
const start = Date.now();
export const minute = 60_000, hour = 60 * minute, day = 24 * hour;
export const ago = (ms: number) => new Date(start - ms).toISOString();
const ahead = (ms: number) => new Date(start + ms).toISOString();

export interface FakeAdmin extends AdminRow { password: string }
const admin = (name: string, email: string, role: Role, age: number, seen: number | null, isActive = true): FakeAdmin => ({
  id: idOf(email), name, email, role, createdAt: ago(age), lastSeenAt: seen === null ? null : ago(seen), isActive, password: 'made up password',
});
export const admins: FakeAdmin[] = [
  admin('Olive Winter', 'owner@example.com', 'owner', 62 * day, 2 * minute),
  admin('Mo Derby', 'moderator@example.com', 'moderator', 40 * day, 5 * hour),
  admin('Nia Bergström-Okafor', 'nia@example.com', 'moderator', 21 * day, 3 * day),
  admin('Teo Lund', 'teo@example.com', 'moderator', 55 * day, 30 * day, false),
];
export interface FakeInvitation extends Invitation { code: string }
export const invitations: FakeInvitation[] = [
  { id: idOf('i1'), email: 'sam@example.com', role: 'moderator', createdAt: ago(2 * day), expiresAt: ahead(5 * day), invitedBy: 'Olive Winter', code: 'a1'.repeat(32) },
];

const cities = [
  ['Lisbon', 'PT', 'Europe/Lisbon', 38.7223, -9.1393], ['Osaka', 'JP', 'Asia/Tokyo', 34.6937, 135.5023], ['Glasgow', 'GB', 'Europe/London', 55.8642, -4.2518],
  ['Manila', 'PH', 'Asia/Manila', 14.5995, 120.9842], ['Monterrey', 'MX', 'America/Monterrey', 25.6866, -100.3161], ['Montréal', 'CA', 'America/Toronto', 45.5019, -73.5674],
  ['Kraków', 'PL', 'Europe/Warsaw', 50.0647, 19.945], ['Accra', 'GH', 'Africa/Accra', 5.6037, -0.187], ['Melbourne', 'AU', 'Australia/Melbourne', -37.8136, 144.9631],
] as const;
const names = ['Ana Ferro', 'Ben Achterberg', '小林 美咲', 'Kwame Boateng', 'Lucía Paredes', 'Zofia Wrona', 'Tariq Haddad', 'Mai Santos', 'Jonah Reyes', 'Élodie Caron', 'أمل ناصر', 'Ruby Tan', 'Piotr Lis', 'Ingrid Moe', 'Dario Conti', 'Hana Sato', 'Callum Reid', 'Yara Nunes', 'Femi Adu', 'Greta Holm', 'Maximiliana Wolfeschlegelsteinhausen', 'Joon Park', 'Sofia Marsh', 'Rafael Dias', 'Asha Rao', 'Noor Karim'];
export interface FakePerson extends PersonItem { email: string; suspendedAt: string | null; bio: string }
export const people: FakePerson[] = Array.from({ length: 74 }, (_, i) => {
  const [city, country] = pick(cities);
  const name = i % 17 === 9 ? null : i < names.length ? names[i]! : `${names[i % names.length]!.split(' ')[0]} ${String.fromCharCode(65 + (i % 26))}.`;
  const joined = i * 0.9 * day + between(0, 20) * hour;
  return {
    id: idOf(`person${i}`), name, city: name && i % 11 !== 4 ? city : null, country: name && i % 11 !== 4 ? country : null, joinedAt: ago(joined),
    lastActiveAt: i % 13 === 6 ? null : ago(Math.min(joined, between(1, 9000) * minute)), status: name ? 'active' : 'unfinished', openReports: 0,
    email: `person${i}@example.com`, suspendedAt: null, bio: pick(['Loud guitars and early trains.', 'Second row, never first.', 'I plan the food.', '']),
  };
});
const suspend = (p: FakePerson, when: number) => Object.assign(p, { status: 'suspended', suspendedAt: ago(when), lastActiveAt: null });
suspend(people[14]!, 9 * day); suspend(people[31]!, 20 * day);
export const deletedPeople = [
  { label: 'deleted-user-a1b2c3d4e5f6', labels: ['deleted-user-a1b2c3d4e5f6'], suspendedAt: ago(12 * day) },
  { label: 'deleted-user-0f9e8d7c6b5a', labels: ['deleted-user-0f9e8d7c6b5a', 'deleted-user-77aa55cc33ee'], suspendedAt: ago(33 * day) },
];

const artists = ['The Paper Comets', 'Night Ferry', 'Marble Arcade', 'Lina Voss', 'Static Orchard', 'Ocho Lunas', 'Kite & Harbour', 'Velvet Tramline', 'Saint Lantern', 'Tin Roof Choir', 'Mirrorfield', 'Yuki and the Tides'];
const venues = ['Harbor Hall', 'The Boiler House', 'Teatro Aurora', 'Old Tram Depot', 'Riverside Arena', 'Blue Room'];
export const concerts: ConcertItem[] = Array.from({ length: 46 }, (_, i) => {
  const [city, country, timeZone] = pick(cities);
  const artist = i === 5 ? 'Saltwater Weekend' : artists[i % artists.length]!;
  const from = (i < 34 ? between(3, 200) * day : -between(2, 80) * day) + 3 * hour;
  const isFromFan = i % 3 !== 1;
  return {
    id: idOf(`concert${i}`), name: artist, artists: i === 5 ? ['Night Ferry', 'Lina Voss', 'Mirrorfield', 'Static Orchard'] : [artist], venue: pick(venues), city, country, timeZone,
    startsAt: ahead(from), endsAt: ahead(from + (i === 5 ? 2 * day : 3 * hour)), status: i === 7 || i === 40 ? 'cancelled' : i === 9 ? 'postponed' : from < 0 ? 'finished' : 'scheduled',
    kind: i === 5 ? 'festival' : 'single', isChecked: !isFromFan || i % 4 === 2, isFromFan, isUnderReview: i === 3, removedAt: i === 40 ? ago(6 * day) : null, openReports: 0,
  };
});
export const placeOf = (c: ConcertItem) => { const [, , , latitude, longitude] = cities.find(([name]) => name === c.city)!; return { latitude, longitude }; };

const groupNames = ['Front row friends', 'Night train crew', 'Two rooms, one map', 'First timers welcome', 'Merch line at noon', 'Slow breakfast club', 'Balcony people', 'Last tram home'];
export interface FakeGroup extends GroupItem { list: { person: FakePerson; role: 'organizer' | 'member'; status: MembershipStatus; joinedAt: string | null }[] }
export const groups: FakeGroup[] = Array.from({ length: 34 }, (_, i) => {
  const concert = concerts[(i * 5) % 34]!, count = between(1, 6), created = i * 1.4 * day + 3 * hour;
  const known = people.filter((p) => p.name);
  const list = Array.from({ length: count + (i % 3) }, (_, n) => ({
    person: known[(i * 7 + n * 3) % known.length]!, role: n === 0 ? ('organizer' as const) : ('member' as const),
    status: (n < count ? 'member' : pick(['requested', 'left', 'declined', 'waitlisted', 'removed'] as const)) as MembershipStatus,
    joinedAt: n < count ? ago(Math.max(created - n * 5 * hour, hour)) : null,
  }));
  return {
    id: idOf(`group${i}`), name: groupNames[i % 8]! + (i > 7 ? ` ${Math.floor(i / 8) + 1}` : ''), status: i % 9 === 8 ? 'closed' : count === 6 ? 'full' : count === 1 ? 'forming' : 'open',
    concert: { id: concert.id, name: concert.name, startsAt: concert.startsAt, timeZone: concert.timeZone }, members: count, maximumMembers: 6, createdAt: ago(created), openReports: 0, list,
  };
});

export interface FakeCase { item: ReportItem; people: ReportPerson[]; reports: Report[]; messageDeleted?: boolean }
const personOf = (p: FakePerson, hasReports = false): ReportPerson => ({
  id: p.id, name: p.name!, isDeleted: false, isSuspended: p.status === 'suspended', action: p.status === 'suspended' ? null : 'suspend', hasReports,
});
function report(key: string, reason: Report['reason'], details: string, when: number, personId: string | null, extra: Partial<Report> = {}): Report {
  return { id: idOf(`report${key}`), reason, details, detailsErased: false, status: 'received', createdAt: ago(when), erasedOn: null, personId, evidence: null, evidenceUnreadable: false, media: null, ...extra };
}
const nothing = { isErased: false, name: null, about: null, age: null, city: null, country: null, groupName: null, organizer: null, members: null, concert: null, venue: null, startsAt: null, link: null, messages: [] };
function fold(type: ReportType, id: string, name: string | null, who: ReportPerson[], reports: Report[]): FakeCase {
  return { item: { type, id, name, status: reports[0]!.status, total: reports.length, people: reports.length, reasons: [...new Set(reports.map((r) => r.reason))], newestAt: reports[0]!.createdAt, erasedOn: reports.find((r) => r.erasedOn)?.erasedOn ?? null }, people: who, reports };
}
const [ana, ben] = [people[0]!, people[1]!], tariq = people[6]!, mai = people[7]!, jonah = people[8]!, darts = people[14]!;
const chat = (from: string, text: string, when: number, more = {}) => ({ from, text, at: ago(when), isReported: false, media: null, isErased: false, ...more });
export const cases: FakeCase[] = [
  fold('user', ben.id, ben.name, [personOf(ben, true)], [
    report('1', 'scam', 'He asked me to pay for the hotel before the group had even voted. When I said no he left and asked somebody else.', 52 * minute, ben.id, { evidence: { ...nothing, name: ben.name, about: ben.bio, city: 'Osaka', country: 'JP' } }),
    report('2', 'scam', 'Wants money first.', 20 * hour, ben.id, { evidence: { ...nothing, name: ben.name, about: ben.bio } }),
    report('3', 'spam', '', 2.2 * day, ben.id, { evidence: { ...nothing, name: ben.name, about: ben.bio } }),
  ]),
  fold('message', idOf('message1'), tariq.name, [personOf(tariq)], [
    report('4', 'harassment', 'This photo was sent after I asked them to stop.', 5 * hour, tariq.id, {
      media: { kind: 'photo', hasFile: true, hasStill: false },
      evidence: { ...nothing, groupName: 'Night train crew', messages: [chat('Lucía Paredes', 'Please stop posting these.', 5.4 * hour), chat(tariq.name!, 'Relax, it is a joke', 5.2 * hour, { isReported: true, media: 'photo' }), chat('Mai Santos', 'It is not funny.', 5.1 * hour)] },
    }),
  ]),
  fold('concert', concerts[3]!.id, concerts[3]!.name, [], [
    report('5', 'fake', 'The band is on another continent that week.', 9 * hour, null, { evidence: { ...nothing, concert: concerts[3]!.name, venue: concerts[3]!.venue, city: concerts[3]!.city, country: concerts[3]!.country, startsAt: '2027-02-14 20:00', link: 'https://example.com/tickets' } }),
    report('6', 'fake', '', 11 * hour, null), report('7', 'other', 'The venue closed in the summer.', 1.6 * day, null),
  ]),
  fold('user', mai.id, mai.name, [personOf(mai, true)], [report('8', 'underage', 'She said she still goes to school.', 1.1 * day, mai.id, { evidence: { ...nothing, name: mai.name, about: mai.bio, age: 19 } })]),
  fold('app', 'all', null, [], [report('9', 'other', 'The map stays grey when I open my group.', 1.4 * day, null)]),
  fold('group', groups[2]!.id, groups[2]!.name, [personOf(ana)], [report('10', 'unsafe', 'They want to climb over the fence at the venue.', 1.9 * day, ana.id, { evidence: { ...nothing, groupName: groups[2]!.name, organizer: ana.name, members: 4, concert: groups[2]!.concert.name } })]),
  fold('message', idOf('message2'), jonah.name, [personOf(jonah)], [report('11', 'spam', '', 3 * day, jonah.id, { status: 'reviewing', media: { kind: 'video', hasFile: true, hasStill: true }, evidence: { ...nothing, groupName: 'Balcony people', messages: [chat(jonah.name!, 'Cheap tickets, write to me', 3 * day, { isReported: true, media: 'video' })] } })]),
  fold('user', 'deleted-user-a1b2c3d4e5f6', null, [{ id: 'deleted-user-a1b2c3d4e5f6', name: 'deleted-user-a1b2c3d4e5f6', isDeleted: true, isSuspended: true, action: null, hasReports: true }], [report('12', 'harassment', '', 13 * day, 'deleted-user-a1b2c3d4e5f6', { status: 'closed', erasedOn: ahead(48 * day), evidence: { ...nothing, isErased: true } })]),
  fold('user', darts.id, darts.name, [personOf(darts, true)], [report('13', 'harassment', 'Sent threats to two of us after we left the group.', 9.2 * day, darts.id, { status: 'closed', evidence: { ...nothing, name: darts.name } })]),
];
for (const { item } of cases) {
  if (item.status === 'closed') continue;
  const target = [...people, ...concerts, ...groups].find((t) => t.id === item.id);
  if (target) target.openReports = item.total;
}

export const decisions: Decision[] = [];
export function decide(by: { id: string; name: string } | null, action: Decision['action'], type: Decision['target']['type'], id: string, name: string | null, note: string, when = 0) {
  decisions.push({ id: idOf(`decision${decisions.length}`), admin: by && { id: by.id, name: by.name }, action, target: { type, id }, name, note, at: when ? ago(when) : new Date().toISOString(), hasReports: cases.some((c) => c.item.type === type && c.item.id === id) });
  decisions.sort((a, b) => b.at.localeCompare(a.at));
}
const [olive, mo, nia] = [admins[0]!, admins[1]!, admins[2]!];
decide(null, 'invite_admin', 'admin', olive.id, olive.name, '', 62 * day);
decide(olive, 'suspend', 'user', people[31]!.id, people[31]!.name, 'Sold tickets that do not exist to three people. Checked with all three.', 20 * day);
decide(nia, 'suspend_deleted', 'user', 'deleted-user-a1b2c3d4e5f6', null, 'Deleted the account right after the threats were reported.', 12 * day);
decide(mo, 'suspend', 'user', darts.id, darts.name, 'Threats to two members, seen in the reported messages.', 9 * day);
decide(mo, 'close', 'user', darts.id, darts.name, 'Suspended, nothing more to do.', 9 * day - 4 * minute);
decide(olive, 'concert_remove', 'concert', concerts[40]!.id, concerts[40]!.name, 'The venue says there is no such concert.', 6 * day);
decide(mo, 'review', 'message', idOf('message2'), jonah.name, 'Waiting for the video to be checked by Olive.', 2.6 * day);
decide(olive, 'invite_admin', 'invitation', idOf('i1'), 'sam@example.com', 'Helps on weekends', 2 * day);
for (let i = 0; i < 24; i++) decide(pick([olive, mo, nia]), 'concert_confirm', 'concert', concerts[(i * 3 + 1) % 34]!.id, concerts[(i * 3 + 1) % 34]!.name, 'Date and venue match the official page.', (10 + i) * day);

export const health: Health = {
  database: true, live: true, queue: { waiting: 0, failed: 0 }, scheduler: { lastRunAt: ago(0.4 * minute), ok: true },
  storage: { mode: 'local', ok: true, waitingFiles: 0, freeBytes: 48_318_382_080 }, errors24h: 0,
};
export const days: Overview['days'] = Array.from({ length: 30 }, (_, i) => {
  const date = new Date(start - (29 - i) * day), weekend = [0, 5, 6].includes(date.getUTCDay()) ? 1.45 : 1, share = i === 29 ? 0.55 : 1;
  return {
    date: date.toISOString().slice(0, 10), newPeople: Math.round((4 + i * 0.16 + between(0, 4)) * weekend * share), newGroups: Math.round((1 + between(0, 3)) * weekend * share),
    messages: Math.round((420 + i * 13 + between(0, 160)) * weekend * share), reports: i === 21 ? 5 : [0, 0, 1, 0, 2, 0, 1][(i * 3) % 7]!,
  };
});

export const caseActions = (c: FakeCase): ('review' | 'close' | 'delete_message')[] => [
  ...(c.item.status === 'received' ? (['review'] as const) : []), ...(c.item.status === 'closed' ? [] : (['close'] as const)),
  ...(c.item.type === 'message' && !c.messageDeleted ? (['delete_message'] as const) : []),
];
export const isSuspending = (action: ReportAction) => action === 'suspend' || action === 'suspend_deleted';
