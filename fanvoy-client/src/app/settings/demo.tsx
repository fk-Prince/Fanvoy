import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { DemoToolsScreen } from '@/features/safety/DemoToolsScreen';

export default function DemoToolsRoute() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('demoTools.title') }} />
      <DemoToolsScreen groupId={groupId} />
    </>
  );
}
