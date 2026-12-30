import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PersonScreen } from '@/features/groups/PersonScreen';

export default function UserRoute() {
  const { t } = useTranslation('groups');
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('person.title') }} />
      <PersonScreen userId={id} />
    </>
  );
}
