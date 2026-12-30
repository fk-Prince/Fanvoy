import { GROUP_RULES } from '@/config/matching';
import { ServiceError } from '@/services/types';

import type { Group, Membership } from './models';

/**
 * Group rules. Every function changes the draft it is given, and checks everything before its first change,
 * so a thrown error leaves the draft as it was.
 */
export type GroupData = { groups: Group[]; memberships: Membership[] };

const MINIMUM_SIZE = 2;

const isPending = (m: Membership) => m.status === 'requested' || m.status === 'waitlisted';

/** When this membership last reached `status`, or null if it never did. */
export function lastChangeTo(membership: Membership, status: Membership['status']): string | null {
  return membership.history.findLast((h) => h.status === status)?.at ?? null;
}

/** Members only, oldest joiner first. */
export function membersOf(data: GroupData, groupId: string): Membership[] {
  const joined = (m: Membership) => Date.parse(lastChangeTo(m, 'member') ?? m.createdAt);
  return data.memberships
    .filter((m) => m.groupId === groupId && m.status === 'member')
    .sort((a, b) => joined(a) - joined(b) || (a.id < b.id ? -1 : 1));
}

/** The group this user is a member of for the concert. */
export function groupOf(data: GroupData, userId: string, concertId: string): Group | null {
  return data.groups.find((g) => g.concertId === concertId
    && data.memberships.some((m) => m.groupId === g.id && m.userId === userId && m.status === 'member')) ?? null;
}

export function statusFor(memberCount: number, maximumMembers: number): Group['status'] {
  if (memberCount === 0) return 'closed';
  if (memberCount >= maximumMembers) return 'full';
  return memberCount >= GROUP_RULES.openFrom ? 'open' : 'forming';
}

export function setStatus(membership: Membership, status: Membership['status'], at: string): void {
  membership.status = status;
  membership.history.push({ status, at });
  membership.updatedAt = at;
}

/** A closed group stays closed. */
function refresh(data: GroupData, group: Group, at: string): void {
  if (group.status !== 'closed') group.status = statusFor(membersOf(data, group.id).length, group.maximumMembers);
  group.updatedAt = at;
}

function groupById(data: GroupData, groupId: string): Group {
  const group = data.groups.find((g) => g.id === groupId);
  if (!group) throw new ServiceError('not_found');
  return group;
}

function openGroupById(data: GroupData, groupId: string): Group {
  const group = groupById(data, groupId);
  if (group.status === 'closed') throw new ServiceError('group_closed');
  return group;
}

/** This user's unanswered request to the group. */
export function pendingRequestOf(data: GroupData, groupId: string, userId: string): Membership | null {
  return data.memberships.find((m) => m.groupId === groupId && m.userId === userId && isPending(m)) ?? null;
}

/** This user's unanswered requests for the concert. */
export function openRequests(data: GroupData, userId: string, concertId: string): Membership[] {
  const groupIds = new Set(data.groups.filter((g) => g.concertId === concertId).map((g) => g.id));
  return data.memberships.filter((m) => m.userId === userId && isPending(m) && groupIds.has(m.groupId));
}

export function wasRemoved(data: GroupData, groupId: string, userId: string): boolean {
  return data.memberships.some((m) => m.groupId === groupId && m.userId === userId
    && (m.status === 'removed' || lastChangeTo(m, 'removed') !== null));
}

/** Open requests become 'left'. */
export function cancelRequests(data: GroupData, userId: string, concertId: string, at: string): void {
  openRequests(data, userId, concertId).forEach((m) => setStatus(m, 'left', at));
}

/**
 * Ends a membership. Passes the organizer role to the longest-standing member, closes the group when nobody is left,
 * and recomputes its status. Does nothing if the user is not a member.
 */
export function endMembership(data: GroupData, groupId: string, userId: string, status: 'left' | 'removed', at: string): void {
  const membership = data.memberships.find((m) => m.groupId === groupId && m.userId === userId && m.status === 'member');
  if (!membership) return;
  const group = groupById(data, groupId);
  setStatus(membership, status, at);
  const next = membersOf(data, groupId)[0];
  if (next && group.organizerId === userId) group.organizerId = next.userId;
  if (!next) {
    // Nobody is left to answer, and an unanswered request would keep using up one of that person's three.
    data.memberships.filter((m) => m.groupId === groupId && isPending(m)).forEach((m) => setStatus(m, 'declined', at));
  }
  refresh(data, group, at);
}

/** Starts a group with its organizer as the first member and cancels their open requests. */
export function foundGroup(
  data: GroupData,
  input: { groupId: string; membershipId: string; concertId: string; userId: string; name: string; maximumMembers: number },
  at: string,
): Group {
  const { groupId, membershipId, concertId, userId, name, maximumMembers } = input;
  checkSize(maximumMembers);
  if (groupOf(data, userId, concertId)) throw new ServiceError('already_in_group');
  cancelRequests(data, userId, concertId, at);
  const group: Group = {
    id: groupId, concertId, name, organizerId: userId, maximumMembers, status: statusFor(1, maximumMembers),
    createdAt: at, updatedAt: at,
  };
  data.groups.push(group);
  data.memberships.push({
    id: membershipId, groupId, userId, status: 'member', note: '', history: [{ status: 'member', at }],
    createdAt: at, updatedAt: at,
  });
  return group;
}

/** Asking again after leaving or being declined continues the same record, so its history stays complete. */
export function requestMembership(
  data: GroupData, input: { membershipId: string; groupId: string; userId: string; note: string }, at: string,
): Membership {
  const { membershipId, groupId, userId, note } = input;
  const group = openGroupById(data, groupId);
  if (wasRemoved(data, groupId, userId)) throw new ServiceError('removed_before');
  if (groupOf(data, userId, group.concertId)) throw new ServiceError('already_in_group');
  if (pendingRequestOf(data, groupId, userId)) throw new ServiceError('already_requested');
  if (membersOf(data, groupId).length >= group.maximumMembers) throw new ServiceError('group_full');
  if (openRequests(data, userId, group.concertId).length >= GROUP_RULES.maximumOpenRequestsPerConcert) {
    throw new ServiceError('too_many_requests');
  }
  const earlier = data.memberships.findLast((m) => m.groupId === groupId && m.userId === userId);
  if (earlier) {
    earlier.note = note;
    setStatus(earlier, 'requested', at);
    return earlier;
  }
  const membership: Membership = {
    id: membershipId, groupId, userId, status: 'requested', note, history: [{ status: 'requested', at }],
    createdAt: at, updatedAt: at,
  };
  data.memberships.push(membership);
  return membership;
}

function pendingById(data: GroupData, groupId: string, membershipId: string): Membership {
  const membership = data.memberships.find((m) => m.id === membershipId && m.groupId === groupId && isPending(m));
  if (!membership) throw new ServiceError('not_found');
  return membership;
}

/** Counts the members at this moment, so it must run in the same step as the save. */
export function acceptRequest(data: GroupData, groupId: string, membershipId: string, at: string): void {
  const group = openGroupById(data, groupId);
  const membership = pendingById(data, groupId, membershipId);
  if (membersOf(data, groupId).length >= Math.min(group.maximumMembers, GROUP_RULES.maximumMembers)) {
    throw new ServiceError('group_full');
  }
  if (groupOf(data, membership.userId, group.concertId)) throw new ServiceError('already_in_group');
  setStatus(membership, 'member', at);
  cancelRequests(data, membership.userId, group.concertId, at);
  refresh(data, group, at);
}

export function declineRequest(data: GroupData, groupId: string, membershipId: string, at: string): void {
  setStatus(pendingById(data, groupId, membershipId), 'declined', at);
}

function checkSize(maximumMembers: number): void {
  if (!Number.isInteger(maximumMembers) || maximumMembers < MINIMUM_SIZE || maximumMembers > GROUP_RULES.maximumMembers) {
    throw new ServiceError('invalid');
  }
}

export function setMaximum(data: GroupData, groupId: string, maximumMembers: number, at: string): void {
  const group = openGroupById(data, groupId);
  checkSize(maximumMembers);
  if (maximumMembers < membersOf(data, groupId).length) throw new ServiceError('below_member_count');
  group.maximumMembers = maximumMembers;
  refresh(data, group, at);
}

export function passRole(data: GroupData, groupId: string, userId: string, at: string): void {
  const group = openGroupById(data, groupId);
  if (!membersOf(data, groupId).some((m) => m.userId === userId)) throw new ServiceError('not_found');
  group.organizerId = userId;
  group.updatedAt = at;
}
