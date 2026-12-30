import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { EditGroupScreen } from '@/features/matches/EditGroupScreen';

export default function EditGroupRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation('matches');
  return (
    <>
      <Stack.Screen options={{ title: t('form.editTitle') }} />
      <EditGroupScreen key={id} groupId={id} />
    </>
  );
}
