import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { NewConcertScreen } from '@/features/concerts/ConcertFormScreens';

export default function NewConcertRoute() {
  const { t } = useTranslation('concerts');
  return (
    <>
      <Stack.Screen options={{ title: t('form.add') }} />
      <NewConcertScreen />
    </>
  );
}
