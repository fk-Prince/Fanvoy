import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { VerificationScreen } from '@/features/safety/VerificationScreen';

export default function VerificationRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('verification.title') }} />
      <VerificationScreen />
    </>
  );
}
