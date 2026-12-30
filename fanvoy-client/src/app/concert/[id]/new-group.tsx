import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { NewGroupScreen } from '@/features/matches/NewGroupScreen';

export default function NewGroupRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation('matches');
  return (
    <>
      <Stack.Screen options={{ title: t('form.newTitle') }} />
      <NewGroupScreen key={id} concertId={id} />
    </>
  );
}
