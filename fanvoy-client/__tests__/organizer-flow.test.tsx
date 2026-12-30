/**
 * Running a group, over the app's real routes, hooks and sample services.
 * Matches → start a group → a request arrives → accept → pass the role → leave.
 */
import { press, pressAndChoose, travelTo } from './support/native-mocks';

import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { services } from '@/services';
import { FEATURED_CONCERT_ID } from '@/services/sample/seed/constants';

test('an organizer starts a group, accepts someone, passes the role on and leaves', async () => {
  await travelTo(services, FEATURED_CONCERT_ID);
  const app = await renderRouter('./src/app', { initialUrl: `/concert/${FEATURED_CONCERT_ID}/matches` });

  await press('Start a group');
  await waitFor(() => expect(app.getPathname()).toBe(`/concert/${FEATURED_CONCERT_ID}/new-group`));
  await press('Start the group');
  await waitFor(() => expect(app.getPathname()).toMatch(/^\/group\/[^/]+$/));
  const groupId = app.getPathname().split('/')[2]!;
  await screen.findByText('No requests right now. New ones appear here for you to answer.');

  // The request appears on the open page by itself.
  await act(async () => expect(await services.demo!.sendIncomingRequest(groupId)).toBe(true));
  const { user, note } = (await services.groups.get(groupId)).requests[0]!;
  await screen.findByText(user.displayName);
  await screen.findByText(note);
  expect(screen.queryByRole('button', { name: `Options for ${user.displayName}` })).toBeNull();
  await press('Accept');

  // Now a member: on the page, and in the data.
  await screen.findByRole('button', { name: `Options for ${user.displayName}` });
  expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  const together = await services.groups.get(groupId);
  expect(together).toMatchObject({ viewer: { kind: 'organizer' }, requests: [] });
  expect(together.members.map((m) => [m.id === user.id, m.isOrganizer])).toEqual(expect.arrayContaining([[true, false], [false, true]]));

  await pressAndChoose(`Options for ${user.displayName}`, 'Make organizer', 'Make organizer');
  // Only an organizer sees requests and can manage people.
  await waitFor(() => expect(screen.queryByText('Requests to join')).toBeNull());
  expect(screen.queryByRole('button', { name: `Options for ${user.displayName}` })).toBeNull();
  expect(await services.groups.get(groupId)).toMatchObject({ viewer: { kind: 'member' } });

  await pressAndChoose('More options', 'Leave the group', 'Leave');
  await waitFor(() => expect(app.getPathname()).toBe(`/concert/${FEATURED_CONCERT_ID}/matches`));
  // Free to join again, so asking and starting a group are back.
  await screen.findByRole('button', { name: 'Start a group' });

  const after = await services.groups.get(groupId);
  expect(after.viewer.kind).toBe('none');
  expect(after.members.map((m) => ({ id: m.id, isOrganizer: m.isOrganizer }))).toEqual([{ id: user.id, isOrganizer: true }]);
  expect((await services.plans.listTrips()).map((trip) => trip.group)).toEqual([null]);
}, 60_000);
