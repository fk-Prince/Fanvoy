/**
 * The whole main flow over the app's real routes, hooks and sample services. Only native modules are replaced.
 * Concert → "I'm going" → sign up or log in → profile → plan → matches → ask → accepted → chat → block.
 */
import { press } from './support/native-mocks';

import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { services } from '@/services';
import { DECLINING_GROUP_ID, FEATURED_CONCERT_ID } from '@/services/sample/seed/constants';

test('a new user goes from a concert to a group chat, and a blocked person disappears', async () => {
  const app = await renderRouter('./src/app', { initialUrl: `/concert/${FEATURED_CONCERT_ID}` });

  // Signed out: "I'm going" asks for an account first and remembers the concert.
  await press('I’m going');
  await waitFor(() => expect(app.getPathname()).toBe('/welcome'));
  await press('Continue with Google');
  await waitFor(() => expect(app.getPathname()).toBe('/profile-setup'));

  await fireEvent.changeText(await screen.findByLabelText(/^Display name/), 'Robin 유나');
  await press(/^Birth date/);
  await fireEvent(await screen.findByTestId('date-picker'), 'valueChange', {}, new Date(1996, 4, 20, 12));
  await press('Done');
  await fireEvent.changeText(screen.getByLabelText(/^Home city/), 'Osaka');
  await press('Save and continue');
  await waitFor(() => expect(app.getPathname()).toBe(`/concert/${FEATURED_CONCERT_ID}/plan`));

  await fireEvent.press(await screen.findByRole('radio', { name: /Yes, I have one/ }));
  await press('Save and see groups');
  await waitFor(() => expect(app.getPathname()).toBe(`/concert/${FEATURED_CONCERT_ID}/matches`));

  // Ask the best group whose made-up organizer says yes.
  const suggestions = await services.groups.suggestions(FEATURED_CONCERT_ID);
  expect(suggestions.length).toBeGreaterThanOrEqual(3);
  const target = suggestions.find((s) => s.group.id !== DECLINING_GROUP_ID)!.group;
  await screen.findByText(target.name);
  const position = suggestions.findIndex((s) => s.group.id === target.id);
  await fireEvent.press((await screen.findAllByRole('button', { name: 'Ask to join' }))[position]!);
  await press('Send request');
  await screen.findByText(/^Asked\. Waiting for/);
  await screen.findByText('You’re in', {}, { timeout: 10_000 });

  // Now a member: the chat opens and a message arrives in it.
  await press('Say hello');
  await waitFor(() => expect(app.getPathname()).toBe(`/group/${target.id}/chat`));
  await fireEvent.changeText(await screen.findByLabelText('Message'), 'Hello from Osaka');
  await press('Send message');
  // Not `waitFor` with an async check: it returns while its own `act` is still open. The app then unmounts only after Jest
  // has put the real clock back, and React Query's five-minute cache timers keep Jest from exiting.
  await screen.findByText(/^Sent /);
  const sent = await services.chat.messages(target.id);
  expect(sent.some((m) => m.isMine && m.text === 'Hello from Osaka')).toBe(true);

  // Blocking someone in the group takes effect at once, everywhere.
  const other = (await services.groups.get(target.id)).members.find((m) => !m.isMe)!;
  await services.safety.block(other.id);
  await expect(services.chat.messages(target.id)).rejects.toMatchObject({ code: expect.stringMatching(/not_allowed|not_found/) });
  await expect(services.groups.get(target.id)).rejects.toMatchObject({ code: 'not_found' });
  await expect(services.profile.getPublic(other.id)).rejects.toMatchObject({ code: 'not_found' });
  const after = await services.groups.suggestions(FEATURED_CONCERT_ID);
  expect(after.flatMap((s) => s.group.members).some((m) => m.id === other.id)).toBe(false);
}, 60_000);
