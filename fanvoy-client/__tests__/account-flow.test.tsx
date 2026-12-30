/**
 * Plans and the account, over the app's real routes, hooks and sample services.
 * Edit a plan → withdraw → sign out and in → delete the account. Then: what a restart of the app keeps.
 */
import { press, pressAndConfirm, travelTo } from './support/native-mocks';

import { act, fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';

import { APP } from '@/config/app';
import { saveDraft } from '@/features/onboarding/draft';
import { services } from '@/services';
import { FEATURED_CONCERT_ID } from '@/services/sample/seed/constants';

const CONCERT = `/concert/${FEATURED_CONCERT_ID}`;

/** A group with one other member, so that it outlives the viewer. */
async function startSharedGroup() {
  const { id } = await services.groups.create(FEATURED_CONCERT_ID, { name: 'Night train crew', maximumMembers: 4 });
  await services.demo!.sendIncomingRequest(id);
  const [request] = (await services.groups.get(id)).requests;
  await services.groups.respond(id, request!.membershipId, true);
  return { groupId: id, friendId: request!.user.id };
}

beforeEach(() => services.demo!.reset());
afterEach(() => { jest.restoreAllMocks(); });

test('a plan can be edited and withdrawn, and the group goes on without the person', async () => {
  await travelTo(services, FEATURED_CONCERT_ID);
  const { groupId, friendId } = await startSharedGroup();
  const app = await renderRouter('./src/app', { initialUrl: CONCERT });

  await press('Edit my plan');
  await waitFor(() => expect(app.getPathname()).toBe(`${CONCERT}/plan`));
  await fireEvent.press(await screen.findByRole('radio', { name: /I’m buying one/ }));
  await fireEvent.changeText(screen.getByLabelText(/^City you’re travelling from/), 'Kobe');
  await press('Save plan');
  await waitFor(() => expect(app.getPathname()).toBe(CONCERT));
  expect(await services.plans.getMine(FEATURED_CONCERT_ID)).toMatchObject({ ticketStatus: 'buying', originCity: 'Kobe' });

  await press('Edit my plan');
  await pressAndConfirm('Withdraw from this concert', 'Withdraw');
  await waitFor(() => expect(app.getPathname()).toBe(CONCERT));
  await screen.findByRole('button', { name: 'I’m going' });

  const group = await services.groups.get(groupId);
  expect(group.viewer.kind).toBe('none');
  expect(group.members.map((m) => ({ id: m.id, isOrganizer: m.isOrganizer }))).toEqual([{ id: friendId, isOrganizer: true }]);
  await testRouter.navigate('/trips');
  await screen.findByText('No trips yet');
}, 60_000);

test('signing out and in keeps the profile, and deleting the account leaves nothing behind', async () => {
  jest.replaceProperty(APP, 'accountDeletion', true);
  const me = await travelTo(services, FEATURED_CONCERT_ID);
  const { groupId, friendId } = await startSharedGroup();
  await services.chat.send(groupId, { clientId: 'sent-1', text: 'A message already sent' });
  const app = await renderRouter('./src/app', { initialUrl: '/profile' });
  await screen.findByText(me.displayName);

  await testRouter.push('/settings');
  await pressAndConfirm('Log out', 'Log out');
  await waitFor(() => expect(app.getPathname()).toBe('/welcome'));
  expect(screen.queryByText(me.displayName)).toBeNull();
  await press('Continue with Google');
  await waitFor(() => expect(app.getPathname()).toBe('/'));
  await testRouter.navigate('/profile');
  await screen.findByText(me.displayName);
  expect(await services.profile.getMine()).toEqual(me);

  // Drafts live outside the services: a half-written message, typed in the real chat, and an unfinished profile edit.
  await testRouter.push(`/group/${groupId}/chat`);
  await fireEvent.changeText(await screen.findByLabelText('Message'), 'A thought never sent');
  await act(async () => saveDraft(me.id, { ...me, bio: 'A bio never saved' }));
  const kept = () => [...mockDevice.plain.values(), ...mockDevice.secure.values()].join('\n');
  await waitFor(() => expect(kept()).toContain('A bio never saved'));
  expect(kept()).toContain('A thought never sent');

  await testRouter.push('/settings');
  await press(/^Delete account/);
  await waitFor(() => expect(app.getPathname()).toBe('/settings/delete-account'));
  await fireEvent(await screen.findByRole('switch'), 'valueChange', true);
  await pressAndConfirm('Delete my account', 'Delete my account');
  await waitFor(() => expect(app.getPathname()).toBe('/'));

  expect(await services.auth.getSession()).toBeNull();
  expect(kept()).not.toMatch(new RegExp(`${me.id}(?!\\d)`));
  for (const trace of [me.displayName, 'A message already sent', 'A thought never sent', 'A bio never saved']) {
    expect(kept()).not.toContain(trace);
  }
  expect(mockDevice.secure.size).toBe(0);

  // The group stays with its other member. A new account on this device starts empty.
  await travelTo(services, FEATURED_CONCERT_ID, 'Noor');
  expect((await services.groups.get(groupId)).members.map((m) => ({ id: m.id, isOrganizer: m.isOrganizer })))
    .toEqual([{ id: friendId, isOrganizer: true }]);
}, 60_000);

test('while deletion is switched off, a link to its page leads to Settings, signed in or not', async () => {
  jest.replaceProperty(APP, 'accountDeletion', false);
  for (const isSignedIn of [false, true]) {
    if (isSignedIn) await travelTo(services, FEATURED_CONCERT_ID);
    const app = await renderRouter('./src/app', { initialUrl: '/settings/delete-account' });
    await waitFor(() => expect(app.getPathname()).toBe('/settings'));
    await screen.findByRole('button', { name: /^Community rules/ });
    if (isSignedIn) await screen.findByRole('button', { name: 'Log out' });
    expect(screen.queryByText(/delete/i)).toBeNull();
    // The password is what is left under that title.
    expect(screen.queryAllByText('Account')).toHaveLength(isSignedIn ? 1 : 0);
    await app.unmount();
  }
}, 60_000);

test('a plan and its group are still there after the app restarts', async () => {
  const me = await travelTo(services, FEATURED_CONCERT_ID);
  await services.groups.create(FEATURED_CONCERT_ID, { name: 'Night train crew', maximumMembers: 4 });
  const plan = await services.plans.getMine(FEATURED_CONCERT_ID);

  // Every module loads again, as in a new launch. Only the device's storage stays.
  jest.resetModules();
  const relaunched = jest.requireActual<typeof import('expo-router/testing-library')>('expo-router/testing-library');
  const fresh = jest.requireActual<typeof import('@/services')>('@/services').services;
  expect(fresh).not.toBe(services);

  const app = await relaunched.renderRouter('./src/app', { initialUrl: '/trips' });
  const trip = await relaunched.screen.findByTestId(`trip-${FEATURED_CONCERT_ID}`);
  relaunched.within(trip).getByText('You’re in Night train crew. Nobody else has joined yet.');
  expect(await fresh.plans.getMine(FEATURED_CONCERT_ID)).toEqual(plan);
  expect(await fresh.profile.getMine()).toEqual(me);
  // The automatic clean-up belongs to the first copy of the library and does not know this app.
  await app.unmount();
}, 60_000);
