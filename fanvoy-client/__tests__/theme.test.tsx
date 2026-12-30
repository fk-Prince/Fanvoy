import './support/native-mocks';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Appearance, StyleSheet } from 'react-native';

import { markWelcomed } from '@/features/onboarding/welcomed';
import { chooseTheme, palettes, useThemeChoice } from '@/theme';

afterEach(async () => {
  chooseTheme('system');
  jest.restoreAllMocks();
});

test('a theme chosen in Settings applies at once, everywhere, and is still there after a restart', async () => {
  const toPhone = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
  await markWelcomed();
  const app = await renderRouter('./src/app', { initialUrl: '/settings/appearance' });
  const titleColor = () => StyleSheet.flatten(screen.getByText('App theme').props.style).color;
  await screen.findByRole('radio', { name: /^Same as this phone/, checked: true });
  expect(titleColor()).toBe(palettes.light.text);

  await fireEvent.press(screen.getByRole('radio', { name: /^Dark/ }));
  expect(titleColor()).toBe(palettes.dark.text);
  expect(toPhone).toHaveBeenLastCalledWith('dark');
  await fireEvent.press(screen.getByRole('radio', { name: /^Light/ }));
  expect(titleColor()).toBe(palettes.light.text);
  expect(toPhone).toHaveBeenLastCalledWith('light');
  await waitFor(async () => expect(await AsyncStorage.getItem('fanvoy.theme.v1')).toContain('"light"'));

  await fireEvent.press(screen.getByRole('radio', { name: /^Same as this phone/ }));
  await screen.findByRole('radio', { name: /^Same as this phone/, checked: true });
  await waitFor(() => expect(toPhone).toHaveBeenLastCalledWith('auto'));
  await app.unmount();
});

test('the button at the top of every tab and of Welcome switches the theme with one tap', async () => {
  jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
  await markWelcomed();
  for (const path of ['/', '/trips', '/chats', '/profile', '/welcome']) {
    chooseTheme('light');
    const app = await renderRouter('./src/app', { initialUrl: path });
    await fireEvent.press(await screen.findByRole('button', { name: 'Switch to the dark theme' }));
    expect(useThemeChoice.getState().choice).toBe('dark');
    await fireEvent.press(screen.getByRole('button', { name: 'Switch to the light theme' }));
    expect(useThemeChoice.getState().choice).toBe('light');
    await app.unmount();
  }
}, 30_000);

test('the source of the map stays findable in Settings, because it leaves the map itself', async () => {
  const app = await renderRouter('./src/app', { initialUrl: '/settings' });
  expect(await screen.findByRole('button', { name: 'Map data. © OpenStreetMap contributors' })).toBeTruthy();
  await app.unmount();
});

test('reads the saved choice, and ignores one it does not know', async () => {
  await AsyncStorage.setItem('fanvoy.theme.v1', JSON.stringify({ state: { choice: 'dark' }, version: 0 }));
  await useThemeChoice.persist.rehydrate();
  expect(useThemeChoice.getState().choice).toBe('dark');
  chooseTheme('system');
  await AsyncStorage.setItem('fanvoy.theme.v1', JSON.stringify({ state: { choice: 'sepia' }, version: 0 }));
  await useThemeChoice.persist.rehydrate();
  expect(useThemeChoice.getState().choice).toBe('system');
});
