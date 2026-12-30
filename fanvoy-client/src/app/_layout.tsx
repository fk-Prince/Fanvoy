import { Stack } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { CrashScreen } from '@/components/CrashScreen';
import { Opening } from '@/components/Opening';
import { useOpeningState } from '@/components/openingState';
import { Providers } from '@/components/Providers';
import { OpenedNotification } from '@/features/groups/OpenedNotification';
import { FirstRun } from '@/features/onboarding/FirstRun';
import { brand, fonts } from '@/theme';

/** A screen that stops with an error is replaced alone, so the way back and the tabs stay. */
export const unstable_settings = { anchor: '(tabs)', screenErrorBoundary: CrashScreen };
/** For everything around the screens. */
export { CrashScreen as ErrorBoundary };

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const { run, isBusy } = useOpeningState();
  const onReady = useCallback(() => setReady(true), []);
  return (
    <View style={{ flex: 1, backgroundColor: brand.plum }}>
      <Providers>
        <Routes />
        <FirstRun onReady={onReady} />
        {ready ? <OpenedNotification /> : null}
      </Providers>
      <Opening key={run} ready={ready && !isBusy} isReplay={run > 0} />
    </View>
  );
}

function Routes() {
  const { t } = useTranslation();
  return (
    <Stack screenOptions={{
      headerShadowVisible: false,
      headerTitleStyle: { fontFamily: fonts.title },
      headerBackButtonDisplayMode: 'minimal',
      headerBackTitle: t('actions.back'),
      title: '',
    }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
    </Stack>
  );
}
