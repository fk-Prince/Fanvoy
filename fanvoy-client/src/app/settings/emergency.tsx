import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { EmergencyScreen } from '@/features/safety/EmergencyScreen';

export default function EmergencyRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('emergency.title') }} />
      <EmergencyScreen />
    </>
  );
}
