import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { RulesScreen } from '@/features/safety/RulesScreen';

export default function RulesRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('rules.title') }} />
      <RulesScreen />
    </>
  );
}
