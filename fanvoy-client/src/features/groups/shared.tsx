import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Notice, StateMessage } from '@/components/ui';
import { useErrorText } from '@/hooks/useErrorText';

/** A failed action, shown next to the control that caused it. */
export function ActionError({ error }: { error: unknown }) {
  const errorText = useErrorText();
  if (!error) return null;
  return <Notice tone="error" body={errorText(error)} />;
}

/** Groups and people need an account, and a retry would not help without one. */
export function SignInNeeded() {
  const { t } = useTranslation('groups');
  return (
    <StateMessage
      icon="person"
      title={t('signIn.title')}
      body={t('signIn.body')}
      action={{ label: t('signIn.action'), kind: 'primary', onPress: () => router.navigate('/welcome') }}
    />
  );
}

export function goBackOr(fallback: '/' | '/trips'): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}

export const openPerson = (id: string) => router.navigate({ pathname: '/user/[id]', params: { id } });
