import {
  acceptRequest, declineRequest, endMembership, foundGroup, groupOf, lastChangeTo, membersOf, passRole, pendingRequestOf,
  requestMembership, setMaximum, setStatus, wasRemoved,
} from '@/domain/group-rules';
import { asShown, rankGroups } from '@/domain/matching';
import { groupSchema, membershipSchema, type Group, type Plan, type User } from '@/domain/models';
import { ageOn, localToday } from '@/domain/time';

import { ServiceError, type GroupService } from '../types';
import { readAsViewer, writeAsViewer } from './auth';
import { newId, nowIso, write, type Database } from './db';
import { DECLINING_GROUP_ID } from './seed/constants';
import { concertView, groupView, isHidden, privacyOf } from './views';

/** How long a made-up organizer takes to answer. */
export const ANSWER_DELAY_MS = 4000;

const groupInputSchema = groupSchema.pick({ name: true, maximumMembers: true });

function parseInput(input: { name: string; maximumMembers: number }) {
  const parsed = groupInputSchema.safeParse(input);
  if (!parsed.success) throw new ServiceError('invalid');
  return parsed.data;
}

function visibleGroup(db: Database, groupId: string, viewerId: string): Group {
  const group = db.groups.find((g) => g.id === groupId);
  if (!group || isHidden(db, groupId, viewerId)) throw new ServiceError('not_found');
  return group;
}

/** The group, if the viewer runs it right now. */
function organizedGroup(db: Database, groupId: string, viewerId: string): Group {
  const group = visibleGroup(db, groupId, viewerId);
  const isMember = membersOf(db, groupId).some((m) => m.userId === viewerId);
  if (!isMember || group.organizerId !== viewerId) throw new ServiceError('not_allowed');
  return group;
}

function requireJoinableConcert(db: Database, concertId: string): void {
  if (!concertView(db, concertId).joinable.ok) throw new ServiceError('concert_closed');
}

/** A person with their active plan for the concert, or null without one. */
function traveller(db: Database, userId: string, concertId: string): { user: User; plan: Plan } | null {
  const user = db.users.find((u) => u.id === userId);
  const plan = db.plans.find((p) => p.userId === userId && p.concertId === concertId && p.status === 'active');
  return user && plan ? { user, plan } : null;
}

function requireTraveller(db: Database, userId: string, concertId: string) {
  const found = traveller(db, userId, concertId);
  if (!found) throw new ServiceError('plan_required');
  return found;
}

const memberTravellers = (db: Database, group: Group) =>
  membersOf(db, group.id).flatMap((m) => traveller(db, m.userId, group.concertId) ?? []);

/** Age limits work both ways: the newcomer's range and every member's. */
function agesFit(db: Database, group: Group, newcomer: { user: User; plan: Plan }): boolean {
  const today = localToday();
  const accepts = (plan: Plan, user: User) => {
    const age = ageOn(user.birthDate, today);
    return age >= plan.ageRange.min && age <= plan.ageRange.max;
  };
  return memberTravellers(db, group).every((m) => accepts(m.plan, newcomer.user) && accepts(newcomer.plan, m.user));
}

/** Everything may have changed since the request was sent, so all of it is checked again here. */
function admit(db: Database, group: Group, membershipId: string): void {
  const request = db.memberships.find((m) => m.id === membershipId && m.groupId === group.id);
  if (!request) throw new ServiceError('not_found');
  requireJoinableConcert(db, group.concertId);
  const newcomer = traveller(db, request.userId, group.concertId);
  if (!newcomer) throw new ServiceError('not_found');
  // One answer for a block and for an age limit, so neither is revealed.
  if (isHidden(db, group.id, request.userId) || !agesFit(db, group, newcomer)) throw new ServiceError('blocked');
  acceptRequest(db, group.id, membershipId, nowIso());
}

// ---------- Made-up organizers ----------

type PendingAnswer = { membershipId: string; requestedAt: string };

/** Answers on their way. The request time is part of the key, so asking again after cancelling gets its own answer. */
const scheduled = new Set<string>();

function awaitingAnswer(db: Database): PendingAnswer[] {
  const viewerId = db.accountUserId;
  if (!viewerId) return [];
  return db.memberships.flatMap((m) => {
    const group = db.groups.find((g) => g.id === m.groupId);
    if (m.userId !== viewerId || m.status !== 'requested' || !group || group.organizerId === viewerId) return [];
    return [{ membershipId: m.id, requestedAt: lastChangeTo(m, 'requested') ?? m.createdAt }];
  });
}

function answer(db: Database, { membershipId, requestedAt }: PendingAnswer): void {
  const stillWaiting = awaitingAnswer(db).some((p) => p.membershipId === membershipId && p.requestedAt === requestedAt);
  const membership = db.memberships.find((m) => m.id === membershipId);
  const group = db.groups.find((g) => g.id === membership?.groupId);
  if (!stillWaiting || !group) return;
  if (group.id !== DECLINING_GROUP_ID) {
    try {
      admit(db, group, membershipId);
      return;
    } catch (error) {
      if (!(error instanceof ServiceError)) throw error;
    }
  }
  declineRequest(db, group.id, membershipId, nowIso());
}

/** Also picks up requests left over from an earlier run of the app, whose timers are gone. */
function scheduleAnswers(db: Database): void {
  for (const pending of awaitingAnswer(db)) {
    const key = `${pending.membershipId}@${pending.requestedAt}`;
    if (scheduled.has(key)) continue;
    scheduled.add(key);
    const waited = Date.now() - Date.parse(pending.requestedAt);
    setTimeout(() => {
      write((draft) => answer(draft, pending), { quiet: true })
        // A failed save leaves the request open; the next look at a group schedules it again.
        .catch(() => undefined)
        .finally(() => scheduled.delete(key));
    }, Math.min(ANSWER_DELAY_MS, Math.max(0, ANSWER_DELAY_MS - waited)));
  }
}

// ---------- Service ----------

export const groups: GroupService = {
  suggestions: (concertId) => readAsViewer((db, viewerId) => {
    scheduleAnswers(db);
    requireJoinableConcert(db, concertId);
    const viewer = requireTraveller(db, viewerId, concertId);
    const mine = groupOf(db, viewerId, concertId);
    const candidates = db.groups
      .filter((g) => g.concertId === concertId && g.id !== mine?.id && !isHidden(db, g.id, viewerId))
      .map((group) => ({ group, members: memberTravellers(db, group).map((m) => asShown(m, privacyOf(db, m.user.id))) }));
    return rankGroups(viewer, candidates, {
      concertId,
      today: localToday(),
      blocks: db.blocks,
      removedGroupIds: db.groups.filter((g) => wasRemoved(db, g.id, viewerId)).map((g) => g.id),
      artists: db.artists,
    }).map(({ groupId, score, isClose, reasons }) => ({ group: groupView(db, groupId, viewerId), score, isClose, reasons }));
  }),

  get: (groupId) => readAsViewer((db, viewerId) => {
    scheduleAnswers(db);
    return groupView(db, visibleGroup(db, groupId, viewerId).id, viewerId);
  }),

  create: (concertId, input) => writeAsViewer((db, viewerId) => {
    requireJoinableConcert(db, concertId);
    requireTraveller(db, viewerId, concertId);
    const group = foundGroup(
      db, { ...parseInput(input), groupId: newId(), membershipId: newId(), concertId, userId: viewerId }, nowIso(),
    );
    return groupView(db, group.id, viewerId);
  }),

  update: (groupId, input) => writeAsViewer((db, viewerId) => {
    const group = organizedGroup(db, groupId, viewerId);
    const { name, maximumMembers } = parseInput(input);
    setMaximum(db, groupId, maximumMembers, nowIso());
    group.name = name;
    return groupView(db, groupId, viewerId);
  }),

  requestToJoin: (groupId, note) => writeAsViewer((db, viewerId) => {
    const group = visibleGroup(db, groupId, viewerId);
    requireJoinableConcert(db, group.concertId);
    const viewer = requireTraveller(db, viewerId, group.concertId);
    const text = membershipSchema.shape.note.safeParse(note.trim());
    if (!text.success) throw new ServiceError('invalid');
    requestMembership(db, { membershipId: newId(), groupId, userId: viewerId, note: text.data }, nowIso());
    // Matching hides these groups. Saying why would give away a member's age.
    if (!agesFit(db, group, viewer)) throw new ServiceError('not_found');
    scheduleAnswers(db);
    return groupView(db, groupId, viewerId);
  }),

  async cancelRequest(groupId) {
    await writeAsViewer((db, viewerId) => {
      const request = pendingRequestOf(db, groupId, viewerId);
      if (!request) throw new ServiceError('not_found');
      setStatus(request, 'left', nowIso());
    });
    // Read separately: the request is cancelled even when a block now hides the group.
    return groups.get(groupId);
  },

  respond: (groupId, membershipId, accept) => writeAsViewer((db, viewerId) => {
    const group = organizedGroup(db, groupId, viewerId);
    if (accept) admit(db, group, membershipId);
    else declineRequest(db, groupId, membershipId, nowIso());
    return groupView(db, groupId, viewerId);
  }),

  leave: (groupId) => writeAsViewer((db, viewerId) => {
    if (!membersOf(db, groupId).some((m) => m.userId === viewerId)) throw new ServiceError('not_allowed');
    endMembership(db, groupId, viewerId, 'left', nowIso());
  }),

  removeMember: (groupId, userId) => writeAsViewer((db, viewerId) => {
    organizedGroup(db, groupId, viewerId);
    if (userId === viewerId) throw new ServiceError('invalid');
    if (!membersOf(db, groupId).some((m) => m.userId === userId)) throw new ServiceError('not_found');
    endMembership(db, groupId, userId, 'removed', nowIso());
    return groupView(db, groupId, viewerId);
  }),

  passOrganizer: (groupId, userId) => writeAsViewer((db, viewerId) => {
    organizedGroup(db, groupId, viewerId);
    passRole(db, groupId, userId, nowIso());
    return groupView(db, groupId, viewerId);
  }),
};
