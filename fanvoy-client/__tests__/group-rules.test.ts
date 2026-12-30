import {
  acceptRequest, cancelRequests, declineRequest, endMembership, foundGroup, groupOf, membersOf, passRole,
  requestMembership, setMaximum, statusFor, type GroupData,
} from '@/domain/group-rules';
import type { Membership } from '@/domain/models';

const T0 = '2027-01-01T00:00:00.000Z';
const NOW = '2027-02-01T00:00:00.000Z';
const day = (n: number) => `2027-01-${String(n).padStart(2, '0')}T00:00:00.000Z`;

/** Adds a group whose first member is the organizer; members joined one day apart, in order. */
function addGroup(data: GroupData, id: string, members: string[], maximumMembers = 6, concertId = 'c1') {
  data.groups.push({
    id, concertId, name: id, organizerId: members[0] ?? 'nobody', maximumMembers,
    status: statusFor(members.length, maximumMembers), createdAt: T0, updatedAt: T0,
  });
  members.forEach((userId, i) => addMembership(data, id, userId, 'member', day(i + 1)));
}

function addMembership(data: GroupData, groupId: string, userId: string, status: Membership['status'], at = T0): string {
  const id = `${groupId}-${userId}`;
  data.memberships.push({ id, groupId, userId, status, note: '', history: [{ status, at }], createdAt: at, updatedAt: at });
  return id;
}

const empty = (): GroupData => ({ groups: [], memberships: [] });
const group = (data: GroupData, id: string) => data.groups.find((g) => g.id === id)!;
const status = (data: GroupData, id: string) => data.memberships.find((m) => m.id === id)?.status;
const ask = (data: GroupData, groupId: string, userId: string) =>
  requestMembership(data, { membershipId: `${groupId}-${userId}`, groupId, userId, note: '' }, NOW);
const code = (expected: string) => expect.objectContaining({ code: expected });

test('status follows the number of members', () => {
  expect([0, 1, 2, 3, 5, 6].map((n) => statusFor(n, 6))).toEqual(['closed', 'forming', 'forming', 'open', 'open', 'full']);
  expect(statusFor(2, 2)).toBe('full');
});

test('members are listed by when they joined, not by when they asked', () => {
  const data = empty();
  addGroup(data, 'g', ['a', 'b']);
  const asked = addMembership(data, 'g', 'early', 'requested', '2026-12-01T00:00:00.000Z');
  acceptRequest(data, 'g', asked, NOW);
  expect(membersOf(data, 'g').map((m) => m.userId)).toEqual(['a', 'b', 'early']);
});

describe('leaving', () => {
  test('the organizer role passes to the longest-standing member', () => {
    const data = empty();
    addGroup(data, 'g', ['a', 'b', 'c']);
    endMembership(data, 'g', 'a', 'left', NOW);
    expect(group(data, 'g')).toMatchObject({ organizerId: 'b', status: 'forming' });
    expect(data.memberships[0]).toMatchObject({ status: 'left', updatedAt: NOW });
    expect(data.memberships[0]?.history.at(-1)).toEqual({ status: 'left', at: NOW });
  });

  test('another member leaving keeps the organizer', () => {
    const data = empty();
    addGroup(data, 'g', ['a', 'b', 'c']);
    endMembership(data, 'g', 'b', 'left', NOW);
    expect(group(data, 'g').organizerId).toBe('a');
  });

  test('an empty group closes, answers its open requests and stays closed', () => {
    const data = empty();
    addGroup(data, 'g', ['a']);
    const waiting = addMembership(data, 'g', 'x', 'requested');
    endMembership(data, 'g', 'a', 'left', NOW);
    expect(group(data, 'g').status).toBe('closed');
    expect(status(data, waiting)).toBe('declined');
    expect(() => ask(data, 'g', 'y')).toThrow(code('group_closed'));
  });

  test('a full group opens again', () => {
    const data = empty();
    addGroup(data, 'g', ['a', 'b', 'c', 'd'], 4);
    expect(group(data, 'g').status).toBe('full');
    endMembership(data, 'g', 'd', 'removed', NOW);
    expect(group(data, 'g').status).toBe('open');
  });

  test('does nothing for someone who is not a member', () => {
    const data = empty();
    addGroup(data, 'g', ['a']);
    const before = JSON.stringify(data);
    endMembership(data, 'g', 'x', 'left', NOW);
    expect(JSON.stringify(data)).toBe(before);
  });
});

describe('asking to join', () => {
  test('allows three open requests per concert and counts other concerts separately', () => {
    const data = empty();
    ['g1', 'g2', 'g3', 'g4'].forEach((id) => addGroup(data, id, [`o-${id}`]));
    addGroup(data, 'elsewhere', ['o'], 6, 'c2');
    ['g1', 'g2', 'g3'].forEach((id) => ask(data, id, 'x'));
    expect(() => ask(data, 'g4', 'x')).toThrow(code('too_many_requests'));
    expect(ask(data, 'elsewhere', 'x').status).toBe('requested');
    declineRequest(data, 'g1', 'g1-x', NOW);
    expect(ask(data, 'g4', 'x').status).toBe('requested');
  });

  test('a removed person cannot ask again, but someone who left can', () => {
    const data = empty();
    addGroup(data, 'g', ['a', 'b', 'c']);
    endMembership(data, 'g', 'b', 'removed', NOW);
    endMembership(data, 'g', 'c', 'left', NOW);
    expect(() => ask(data, 'g', 'b')).toThrow(code('removed_before'));
    ask(data, 'g', 'c');
    const records = data.memberships.filter((m) => m.userId === 'c');
    expect(records).toHaveLength(1);
    expect(records[0]?.history.map((h) => h.status)).toEqual(['member', 'left', 'requested']);
  });

  test('refuses full groups, repeated requests and people who already have a group', () => {
    const data = empty();
    addGroup(data, 'full', ['a', 'b'], 2);
    addGroup(data, 'g', ['c']);
    expect(() => ask(data, 'full', 'x')).toThrow(code('group_full'));
    ask(data, 'g', 'x');
    expect(() => ask(data, 'g', 'x')).toThrow(code('already_requested'));
    expect(() => ask(data, 'g', 'a')).toThrow(code('already_in_group'));
  });
});

describe('answering', () => {
  test('accepting cancels the other requests for that concert only', () => {
    const data = empty();
    addGroup(data, 'g1', ['a', 'b']);
    addGroup(data, 'g2', ['c']);
    addGroup(data, 'other', ['d'], 6, 'c2');
    ['g1', 'g2', 'other'].forEach((id) => ask(data, id, 'x'));
    acceptRequest(data, 'g1', 'g1-x', NOW);
    expect([status(data, 'g1-x'), status(data, 'g2-x'), status(data, 'other-x')]).toEqual(['member', 'left', 'requested']);
    expect(group(data, 'g1').status).toBe('open');
    expect(groupOf(data, 'x', 'c1')?.id).toBe('g1');
    expect(groupOf(data, 'x', 'c2')).toBeNull();
  });

  test('the last spot goes to one person and a failed accept changes nothing', () => {
    const data = empty();
    addGroup(data, 'g', ['a', 'b', 'c', 'd', 'e']);
    ask(data, 'g', 'x');
    ask(data, 'g', 'y');
    acceptRequest(data, 'g', 'g-x', NOW);
    const before = JSON.stringify(data);
    expect(() => acceptRequest(data, 'g', 'g-y', NOW)).toThrow(code('group_full'));
    expect(JSON.stringify(data)).toBe(before);
    expect(membersOf(data, 'g')).toHaveLength(6);
  });

  test('a request can be answered once', () => {
    const data = empty();
    addGroup(data, 'g', ['a']);
    ask(data, 'g', 'x');
    declineRequest(data, 'g', 'g-x', NOW);
    expect(() => acceptRequest(data, 'g', 'g-x', NOW)).toThrow(code('not_found'));
  });

  test('cancelRequests leaves memberships alone', () => {
    const data = empty();
    addGroup(data, 'g1', ['x']);
    addGroup(data, 'g2', ['c']);
    addMembership(data, 'g2', 'x', 'requested');
    cancelRequests(data, 'x', 'c1', NOW);
    expect([status(data, 'g1-x'), status(data, 'g2-x')]).toEqual(['member', 'left']);
  });
});

test('starting a group makes the founder its organizer, once per concert', () => {
  const data = empty();
  addGroup(data, 'g', ['a']);
  ask(data, 'g', 'x');
  const input = { groupId: 'new', membershipId: 'new-x', concertId: 'c1', userId: 'x', name: 'New', maximumMembers: 4 };
  expect(foundGroup(data, input, NOW)).toMatchObject({ organizerId: 'x', status: 'forming' });
  expect(status(data, 'g-x')).toBe('left');
  expect(() => foundGroup(data, { ...input, groupId: 'again' }, NOW)).toThrow(code('already_in_group'));
  expect(() => foundGroup(data, { ...input, userId: 'y', maximumMembers: 7 }, NOW)).toThrow(code('invalid'));
});

test('the maximum stays between the current count and 6', () => {
  const data = empty();
  addGroup(data, 'g', ['a', 'b', 'c']);
  expect(() => setMaximum(data, 'g', 2, NOW)).toThrow(code('below_member_count'));
  expect(() => setMaximum(data, 'g', 7, NOW)).toThrow(code('invalid'));
  setMaximum(data, 'g', 3, NOW);
  expect(group(data, 'g')).toMatchObject({ maximumMembers: 3, status: 'full' });
  setMaximum(data, 'g', 5, NOW);
  expect(group(data, 'g').status).toBe('open');
});

test('the role passes only to a member', () => {
  const data = empty();
  addGroup(data, 'g', ['a', 'b']);
  addMembership(data, 'g', 'x', 'requested');
  expect(() => passRole(data, 'g', 'x', NOW)).toThrow(code('not_found'));
  passRole(data, 'g', 'b', NOW);
  expect(group(data, 'g').organizerId).toBe('b');
});
