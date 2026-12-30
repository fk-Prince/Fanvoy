import './support/native-mocks';

import { renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { markWelcomed } from '@/features/onboarding/welcomed';

/** Proof that a route shows its own content, not just an empty navigator. */
const CONTENT: Record<string, string> = {
  '/': 'Search by artist, festival, venue or city', '/trips': 'Your trips will be here',
  '/chats': 'Log in to see your chats', '/profile': 'Your profile',
  '/concert/new': 'Log in to add a concert', '/concert/unknown/edit': 'Log in to add a concert',
};

test('every tab, settings screen and concert form opens signed out without crashing', async () => {
  await markWelcomed();
  const paths = ['/', '/trips', '/chats', '/profile', '/settings', '/settings/rules', '/settings/emergency', '/settings/language', '/settings/appearance',
    '/settings/currency', '/settings/privacy', '/settings/notifications', '/settings/blocked', '/settings/verification',
    '/settings/demo', '/concert/new', '/concert/unknown/edit', '/welcome', '/profile-setup', '/report?targetType=app&targetId=app'];
  for (const path of paths) {
    const app = await renderRouter('./src/app', { initialUrl: path });
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(app.getPathname()).toBe(path.split('?')[0]);
    expect(screen.toJSON()).not.toBeNull();
    const content = CONTENT[path];
    if (content) expect(screen.queryByText(content) ?? screen.queryByLabelText(content)).not.toBeNull();
    await app.unmount();
  }
}, 60_000);
