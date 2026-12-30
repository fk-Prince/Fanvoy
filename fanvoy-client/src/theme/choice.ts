import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

const readChoice = (saved: unknown): ThemeChoice | undefined => {
  const value = (saved as { choice?: unknown } | null | undefined)?.choice;
  return THEME_CHOICES.find((choice) => choice === value);
};

/** Belongs to this phone, not to the account, so it also works signed out and without a connection. */
export const useThemeChoice = create<{ choice: ThemeChoice }>()(persist(() => ({ choice: 'system' as ThemeChoice }), {
  name: 'fanvoy.theme.v1',
  storage: createJSONStorage(() => AsyncStorage),
  merge: (saved, current) => ({ choice: readChoice(saved) ?? current.choice }),
}));

export const chooseTheme = (choice: ThemeChoice) => useThemeChoice.setState({ choice });
