import { Redirect, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { APP } from '@/config/app';
import { DeleteAccountScreen } from '@/features/safety/DeleteAccountScreen';

export default function DeleteAccountRoute() {
  const { t } = useTranslation('safety');
  // A link can still name this page while deletion is switched off.
  if (!APP.accountDeletion) return <Redirect href="/settings" />;
  return (
    <>
      <Stack.Screen options={{ title: t('deleteAccount.title') }} />
      <DeleteAccountScreen />
    </>
  );
}
