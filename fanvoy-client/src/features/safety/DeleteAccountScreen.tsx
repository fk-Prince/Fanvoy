import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button, Row, Screen, SwitchRow, Text } from '@/components/ui';
import { APP } from '@/config/app';
import { useDeleteAccount } from '@/hooks/queries';
import { confirm, notify } from '@/lib/dialogs';
import { space } from '@/theme';

import { ChangeError, Padded, RowGroup } from './parts';

export function DeleteAccountScreen() {
  const { t } = useTranslation('safety');
  const [understood, setUnderstood] = useState(false);
  const remove = useDeleteAccount();

  const onDelete = async () => {
    const sure = await confirm({
      title: t('deleteAccount.confirmTitle'),
      message: t('deleteAccount.confirmBody'),
      confirmLabel: t('deleteAccount.action'),
      destructive: true,
    });
    if (!sure) return;
    remove.mutate(undefined, {
      onSuccess: () => {
        router.dismissTo('/');
        notify(t('deleteAccount.doneTitle'), t('deleteAccount.doneBody'));
      },
    });
  };

  return (
    <Screen
      padded={false}
      footer={(
        <>
          <ChangeError error={remove.error} />
          <Button
            kind="destructive"
            label={t('deleteAccount.action')}
            disabled={!understood}
            loading={remove.isPending}
            onPress={() => void onDelete()}
          />
        </>
      )}>
      <RowGroup first title={t('deleteAccount.removedTitle')}>
        <Row title={t('deleteAccount.removed.profile')} />
        <Row title={t('deleteAccount.removed.plans')} />
        <Row title={t('deleteAccount.removed.groups')} detail={t('deleteAccount.removed.groupsDetail')} />
        <Row title={t('deleteAccount.removed.messages')} />
        <Row title={t('deleteAccount.removed.blocks')} />
      </RowGroup>
      <RowGroup title={t('deleteAccount.keptTitle')}>
        <Row title={t('deleteAccount.kept')} detail={t('deleteAccount.keptDetail')} />
        <Row title={t('deleteAccount.keptConcerts')} detail={t('deleteAccount.keptConcertsDetail')} />
        {/* Only a server keeps these. The demo has nobody else's reports or blocks. */}
        {APP.isDemo ? null : <Row title={t('deleteAccount.keptReports')} detail={t('deleteAccount.keptReportsDetail')} />}
        {APP.isDemo ? null : <Row title={t('deleteAccount.keptBlocks')} detail={t('deleteAccount.keptBlocksDetail')} />}
        {APP.isDemo ? null : <Row title={t('deleteAccount.keptLimits')} detail={t('deleteAccount.keptLimitsDetail')} />}
      </RowGroup>
      {APP.isDemo ? (
        <Padded top={space.sm}><Text variant="small" color="textMuted">{t('deleteAccount.demoNote')}</Text></Padded>
      ) : null}
      <RowGroup>
        <SwitchRow
          title={t('deleteAccount.understand')}
          detail={t('deleteAccount.understandDetail')}
          value={understood}
          onChange={setUnderstood}
          disabled={remove.isPending}
        />
      </RowGroup>
    </Screen>
  );
}
