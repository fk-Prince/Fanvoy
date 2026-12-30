import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { EditConcertScreen } from '@/features/concerts/ConcertFormScreens';

export default function EditConcertRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation('concerts');
  return (
    <>
      <Stack.Screen options={{ title: t('form.editTitle') }} />
      <EditConcertScreen key={id} concertId={id} />
    </>
  );
}
