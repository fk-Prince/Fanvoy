import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Welcome } from '@/features/onboarding/Welcome';

export default function WelcomeRoute() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const { t } = useTranslation('profile');
  return (
    <>
      <Stack.Screen options={{ title: t('welcome.title'), headerShown: false }} />
      <Welcome next={next} />
    </>
  );
}
