import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ReportScreen, reportTarget } from '@/features/safety/ReportScreen';

export default function ReportRoute() {
  const params = useLocalSearchParams<{ targetType?: string; targetId?: string; name?: string }>();
  const { t } = useTranslation('safety');
  const target = reportTarget(params);
  return (
    <>
      <Stack.Screen options={{ title: t('report.title') }} />
      <ReportScreen key={`${target.type}:${target.id}`} target={target} />
    </>
  );
}
