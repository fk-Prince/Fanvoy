import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ConcertPage } from '@/features/concerts/ConcertPage';

export default function ConcertRoute() {
  const { t } = useTranslation('concerts');
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('page.title') }} />
      <ConcertPage id={id} />
    </>
  );
}
