import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { BlockedScreen } from '@/features/safety/BlockedScreen';

export default function BlockedRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('blocked.title') }} />
      <BlockedScreen />
    </>
  );
}
