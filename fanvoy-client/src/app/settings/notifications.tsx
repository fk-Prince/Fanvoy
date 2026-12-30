import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { NotificationsScreen } from '@/features/safety/NotificationsScreen';

export default function NotificationsRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('notifications.title') }} />
      <NotificationsScreen />
    </>
  );
}
