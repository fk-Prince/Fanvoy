import './support/native-mocks';

import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { forgetWelcome } from '@/features/onboarding/welcomed';

const start = (initialUrl = '/') => renderRouter('./src/app', { initialUrl });
const BROWSE = 'Browse concerts without an account';

beforeEach(() => forgetWelcome());

test('the opening screen covers a first start, then Welcome shows, and it is not shown again', async () => {
  const first = await start();
  expect(screen.getAllByLabelText('Fanvoy').length).toBeGreaterThan(0);
  await waitFor(() => expect(first.getPathname()).toBe('/welcome'));
  await fireEvent.press(await screen.findByRole('button', { name: BROWSE }));
  await waitFor(() => expect(first.getPathname()).toBe('/'));
  await screen.findByLabelText('Search by artist, festival, venue or city');
  // Long enough for the opening screen to have left: nothing named after the app covers the concerts.
  await waitFor(() => expect(screen.queryByLabelText('Fanvoy')).toBeNull(), { timeout: 3000 });
  await first.unmount();

  const second = await start();
  await screen.findByLabelText('Search by artist, festival, venue or city');
  await act(async () => { await Promise.resolve(); });
  expect(second.getPathname()).toBe('/');
  await second.unmount();
});

test('a link to a concert opens the concert, not Welcome', async () => {
  const app = await start('/concert/concert-06');
  await screen.findByRole('button', { name: 'I’m going' });
  expect(app.getPathname()).toBe('/concert/concert-06');
  await app.unmount();
});
