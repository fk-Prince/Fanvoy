import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ProfileSetup } from '@/features/onboarding/ProfileSetup';

export default function ProfileSetupRoute() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const { t } = useTranslation('profile');
  return (
    <>
      <Stack.Screen options={{ title: t('setup.title') }} />
      <ProfileSetup next={next} />
    </>
  );
}
