import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { CurrencyScreen } from '@/features/safety/CurrencyScreen';

export default function CurrencyRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('currency.title') }} />
      <CurrencyScreen />
    </>
  );
}
