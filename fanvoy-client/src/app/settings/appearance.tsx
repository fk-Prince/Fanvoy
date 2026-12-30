import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { AppearanceScreen } from '@/features/safety/AppearanceScreen';

export default function AppearanceRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('appearance.title') }} />
      <AppearanceScreen />
    </>
  );
}
