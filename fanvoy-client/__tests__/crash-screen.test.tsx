import './support/native-mocks';

import { Stack } from 'expo-router';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import * as SplashScreen from 'expo-splash-screen';
import { Text } from 'react-native';

import * as RootLayout from '@/app/_layout';
import { CrashScreen } from '@/components/CrashScreen';

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true), hideAsync: jest.fn(async () => undefined),
}));

const SECRET = 'what someone typed';
let isBroken = true;
function Fragile() {
  if (isBroken) throw new Error(SECRET);
  return <Text>Works again</Text>;
}

beforeEach(() => {
  isBroken = true;
  // React reports every caught error here as well.
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

test('a broken screen says so without the error itself, and trying again brings it back', async () => {
  await renderRouter({
    _layout: { default: () => <Stack />, unstable_settings: { screenErrorBoundary: CrashScreen } },
    index: Fragile,
  });
  await screen.findByText('Something went wrong. Try again.');
  expect(screen.queryByText(new RegExp(SECRET))).toBeNull();
  expect(SplashScreen.hideAsync).toHaveBeenCalled();

  isBroken = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Works again');
});

test('the crash screen works in place of the whole app, without anything around it', async () => {
  await renderRouter({ _layout: { default: Fragile, ErrorBoundary: CrashScreen }, index: () => null });
  await screen.findByRole('button', { name: 'Try again' });
});

test('the app uses it for its screens and for itself', () => {
  expect(RootLayout.unstable_settings.screenErrorBoundary).toBe(CrashScreen);
  expect(RootLayout.ErrorBoundary).toBe(CrashScreen);
});
