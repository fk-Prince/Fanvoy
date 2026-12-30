import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { MeetingPointScreen } from '@/features/chat/MeetingPointScreen';

export default function MeetingPointRoute() {
  const { t } = useTranslation('chat');
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('meeting.title') }} />
      <MeetingPointScreen groupId={id} />
    </>
  );
}
