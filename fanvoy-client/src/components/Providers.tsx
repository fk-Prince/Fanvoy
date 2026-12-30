import { Outfit_600SemiBold, Outfit_800ExtraBold, useFonts } from '@expo-google-fonts/outfit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { Appearance, Platform } from 'react-native';

import { refreshAll, refreshChat, useSettings } from '@/hooks/queries';
import i18n, { deviceLanguage } from '@/i18n';
import { services, ServiceError } from '@/services';
import { palettes, useIsDark, useThemeChoice } from '@/theme';

import { SessionWatch } from './SessionWatch';

// Opening hides it once its own copy of the symbol is on screen.
void SplashScreen.preventAutoHideAsync();

/** Applies the saved language at start-up, and again when a reset or a deleted account brings back the default. */
function SavedLanguage() {
  const saved = useSettings().data?.language;
  useEffect(() => {
    if (!saved) return;
    const language = saved === 'system' ? deviceLanguage() : saved;
    if (i18n.language !== language) void i18n.changeLanguage(language);
  }, [saved]);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  const dark = useIsDark();
  const choice = useThemeChoice((state) => state.choice);
  const colors = dark ? palettes.dark : palettes.light;
  const base = dark ? DarkTheme : DefaultTheme;
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: 'always',
        staleTime: 30_000,
        // Only a lost connection is worth retrying; every other error is a real answer.
        retry: (count, error) => error instanceof ServiceError && error.code === 'network' && count < 1,
      },
      mutations: { networkMode: 'always' },
    },
  }));
  const [fontsReady, fontError] = useFonts({ Outfit_600SemiBold, Outfit_800ExtraBold });
  const ready = fontsReady || !!fontError;

  // Keyboards, dialogs, date pickers and menus are drawn by the phone and follow this, not our colors.
  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme(choice === 'system' ? 'auto' : choice);
  }, [choice]);
  useEffect(() => services.subscribe((only) => void (only === 'chat' ? refreshChat : refreshAll)(client)), [client]);

  if (!ready) return null;
  return (
    <QueryClientProvider client={client}>
      <SavedLanguage />
      <SessionWatch />
      <ThemeProvider value={{
        ...base,
        colors: {
          ...base.colors, primary: colors.text, background: colors.background, card: colors.background,
          text: colors.text, border: colors.divider, notification: colors.accent,
        },
      }}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        {children}
      </ThemeProvider>
    </QueryClientProvider>
  );
}
