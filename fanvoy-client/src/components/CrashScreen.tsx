import type { ErrorBoundaryProps } from 'expo-router';
import { HeaderHeightContext } from 'expo-router/react-navigation';
import * as SplashScreen from 'expo-splash-screen';
import { use, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { Screen, StateMessage } from '@/components/ui';

/**
 * In place of a screen, or of the whole app, that stopped with an error. It must not need anything from Providers: that
 * may be what failed. The error itself is not shown, because it can hold what someone typed.
 */
export function CrashScreen({ retry }: ErrorBoundaryProps) {
  const { t } = useTranslation();
  const hasHeader = !!use(HeaderHeightContext);
  // The app may have stopped before the opening screen could take the native splash screen away.
  useEffect(() => { SplashScreen.hideAsync().catch(() => undefined); }, []);
  return (
    <Screen padded={false} topInset={!hasHeader}>
      <StateMessage
        icon="error"
        title={t('states.errorTitle')}
        body={t('errors.unknown')}
        action={{ label: t('actions.retry'), onPress: () => void retry() }}
      />
    </Screen>
  );
}
