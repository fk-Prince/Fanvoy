import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PinnedScreen } from '@/features/chat/PinnedScreen';

export default function PinnedRoute() {
  const { t } = useTranslation('chat');
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('pins.title') }} />
      <PinnedScreen groupId={id} />
    </>
  );
}
