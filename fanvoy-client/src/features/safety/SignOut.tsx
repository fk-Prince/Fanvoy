import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui';
import { APP } from '@/config/app';
import { useSignOut } from '@/hooks/queries';
import { confirm } from '@/lib/dialogs';
import { space } from '@/theme';

import { leaveToWelcome } from './leaveToWelcome';
import { ChangeError, Padded } from './parts';

/** On the Profile tab and at the end of Settings. Asks first, then plays the opening screen and ends at Welcome. */
export function SignOut() {
  const { t } = useTranslation('safety');
  const signOut = useSignOut();
  const onSignOut = async () => {
    const sure = await confirm({
      title: t('settings.signOutTitle'),
      message: t(APP.isDemo ? 'settings.signOutBody' : 'settings.signOutBodyAccount'),
      confirmLabel: t('settings.signOut'),
    });
    if (!sure) return;
    // Awaited because this button disappears with the session. A failure shows above the button.
    await leaveToWelcome(() => signOut.mutateAsync());
  };
  return (
    <Padded top={space.lg}>
      <ChangeError error={signOut.error} />
      <Button kind="secondary" label={t('settings.signOut')} loading={signOut.isPending} onPress={() => void onSignOut()} />
    </Padded>
  );
}
