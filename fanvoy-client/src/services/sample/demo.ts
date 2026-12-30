import { GROUP_RULES } from '@/config/matching';
import { groupOf, membersOf, openRequests, pendingRequestOf, requestMembership, wasRemoved } from '@/domain/group-rules';
import type { Group, Plan, User } from '@/domain/models';
import { addDays, ageOn, dateInZone, localToday } from '@/domain/time';

import type { DemoService } from '../types';
import { auth } from './auth';
import {
  getControls, isBlocked, newId, nowIso, requireUser, resetDatabase, setControls, stamps, write, type Database,
} from './db';
import { concertView } from './views';

/** What the made-up fans write. Sample data, like their names, so it is not translated. */
const NOTES = [
  'Hi! I would love to join your group for this one.',
  'Hello, your group looks like a good fit. Is there still space?',
  'Hey, I am going on my own and would be happy to join you.',
];

const activePlan = (db: Database, userId: string, concertId: string) =>
  db.plans.find((p) => p.userId === userId && p.concertId === concertId && p.status === 'active');

/** Both people must be inside the age range of the other. Without a plan there is no range to miss. */
function agesFit(db: Database, concertId: string, a: User, b: User): boolean {
  const today = localToday();
  const accepts = (one: User, other: User) => {
    const range = activePlan(db, one.id, concertId)?.ageRange;
    const age = ageOn(other.birthDate, today);
    return !range || (age >= range.min && age <= range.max);
  };
  return accepts(a, b) && accepts(b, a);
}

function findCandidate(db: Database, group: Group): User | undefined {
  const { id: groupId, concertId } = group;
  const memberIds = new Set(membersOf(db, groupId).map((m) => m.userId));
  const members = db.users.filter((u) => memberIds.has(u.id));
  const hasNoPlan = (u: User) => Number(!activePlan(db, u.id, concertId));
  const askedBefore = (u: User) => Number(db.memberships.some((m) => m.groupId === groupId && m.userId === u.id));
  return db.users
    .filter((u) => u.id !== db.accountUserId
      && !groupOf(db, u.id, concertId)
      && !pendingRequestOf(db, groupId, u.id)
      && !wasRemoved(db, groupId, u.id)
      && openRequests(db, u.id, concertId).length < GROUP_RULES.maximumOpenRequestsPerConcert
      && members.every((m) => !isBlocked(db, u.id, m.id) && agesFit(db, concertId, u, m)))
    .sort((a, b) => askedBefore(a) - askedBefore(b) || hasNoPlan(a) - hasNoPlan(b) || (a.id < b.id ? -1 : 1))[0];
}

function simplePlan(db: Database, user: User, concertId: string): Plan {
  const { startsAt, endsAt, venue } = concertView(db, concertId);
  return {
    id: newId(), userId: user.id, concertId, status: 'active', ...stamps(),
    ticketStatus: 'have', ticketSection: null,
    originCity: user.homeCity, originCountry: user.homeCountry,
    arrivalDate: dateInZone(startsAt, venue.timeZone), departureDate: addDays(dateInZone(endsAt, venue.timeZone), 1),
    budget: null, needs: ['company'], room: null, ageRange: { min: 18, max: 99 },
  };
}

export const demo: DemoService = {
  getControls,
  setControls,

  sendIncomingRequest: (groupId) => write((db) => {
    const viewerId = requireUser(db);
    const group = db.groups.find((g) => g.id === groupId);
    if (!group || group.organizerId !== viewerId || group.status === 'closed' || group.status === 'full') return false;
    if (!concertView(db, group.concertId).joinable.ok) return false;
    const user = findCandidate(db, group);
    if (!user) return false;
    if (!activePlan(db, user.id, group.concertId)) db.plans.push(simplePlan(db, user, group.concertId));
    const note = NOTES[db.memberships.filter((m) => m.groupId === groupId).length % NOTES.length] ?? '';
    requestMembership(db, { membershipId: newId(), groupId, userId: user.id, note }, nowIso());
    return true;
  }),

  async reset() {
    // First, or a simulated connection failure would also stop the reset.
    setControls({ failRequests: false, slow: false });
    await auth.signOut();
    await resetDatabase();
  },
};
