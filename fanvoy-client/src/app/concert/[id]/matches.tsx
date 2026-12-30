import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { MatchesScreen } from '@/features/matches/MatchesScreen';

export default function MatchesRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation('matches');
  return (
    <>
      <Stack.Screen options={{ title: t('title') }} />
      <MatchesScreen key={id} concertId={id} />
    </>
  );
}
