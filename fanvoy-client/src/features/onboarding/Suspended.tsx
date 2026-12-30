import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Notice, Text } from '@/components/ui';
import { APP } from '@/config/app';
import { useDeleteAccount } from '@/hooks/queries';
import { confirm, notify } from '@/lib/dialogs';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

import { useHardwareBack } from './useHardwareBack';

/**
 * What a suspended person sees after signing in. While `APP.accountDeletion` is on they can still delete the account,
 * with a token that is good for nothing else and is gone with this screen. Without one there is no account left to delete.
 */
export function Suspended({ deletionToken, onBack }: { deletionToken?: string; onBack: () => void }) {
  const { t } = useTranslation(['profile', 'common', 'safety']);
  const remove = useDeleteAccount();
  useHardwareBack(onBack, !remove.isPending);

  const askToDelete = async (token: string) => {
    const sure = await confirm({
      title: t('safety:deleteAccount.confirmTitle'),
      message: t('safety:deleteAccount.confirmBody'),
      confirmLabel: t('safety:deleteAccount.action'),
      destructive: true,
    });
    if (!sure) return;
    remove.mutate({ deletionToken: token }, {
      onSuccess: () => {
        notify(t('safety:deleteAccount.doneTitle'), t('safety:deleteAccount.doneBody'));
        onBack();
      },
    });
  };
  const problem = remove.error ? errorCode(remove.error) : null;

  return (
    <View style={{ gap: space.xl }}>
      <Notice tone="error" title={t('common:sessionEnd.suspendedTitle')} body={t('suspended.body')} />
      {APP.accountDeletion && deletionToken ? (
        <View style={{ gap: space.md }}>
          <Text>{t('suspended.delete')}</Text>
          {/* Refused means that the time to delete it has run out. */}
          {problem ? <Notice tone="error" body={problem === 'not_signed_in' ? t('suspended.tooLate') : t(`common:errors.${problem}`)} /> : null}
          <Button
            kind="destructive" label={t('safety:deleteAccount.action')} onPress={() => void askToDelete(deletionToken)}
            loading={remove.isPending} disabled={problem === 'not_signed_in'}
          />
        </View>
      ) : null}
      <Button kind="quiet" label={t('suspended.back')} onPress={onBack} disabled={remove.isPending} />
    </View>
  );
}
