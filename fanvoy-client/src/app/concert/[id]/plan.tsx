import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PlanScreen } from '@/features/plan/PlanScreen';

export default function PlanRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation('plan');
  return (
    <>
      <Stack.Screen options={{ title: t('title') }} />
      <PlanScreen key={id} concertId={id} />
    </>
  );
}
