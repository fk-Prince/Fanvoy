import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { PhonesScreen } from '@/features/safety/PhonesScreen';

export default function PhonesRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('phones.title') }} />
      <PhonesScreen />
    </>
  );
}
