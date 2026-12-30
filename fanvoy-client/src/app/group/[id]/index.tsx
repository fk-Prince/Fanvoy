import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { GroupScreen } from '@/features/groups/GroupScreen';

export default function GroupRoute() {
  const { t } = useTranslation('groups');
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('title') }} />
      <GroupScreen groupId={id} />
    </>
  );
}
