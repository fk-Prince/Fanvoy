import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { LanguageScreen } from '@/features/safety/LanguageScreen';

export default function LanguageRoute() {
  const { t } = useTranslation('safety');
  return (
    <>
      <Stack.Screen options={{ title: t('language.title') }} />
      <LanguageScreen />
    </>
  );
}
