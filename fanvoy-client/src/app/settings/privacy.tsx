import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PrivacyScreen } from '@/features/safety/PrivacyScreen';

export default function PrivacyRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('privacy.title') }} />
      <PrivacyScreen />
    </>
  );
}
