import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Notice, QueryView, RadioGroup, Screen, StateMessage, SwitchRow, Text } from '@/components/ui';
import { APP } from '@/config/app';
import type { GroupView } from '@/domain/models';
import { forgetAccount, useSession, useTrips } from '@/hooks/queries';
import { clearDeviceData } from '@/features/deviceData';
import { confirm } from '@/lib/dialogs';
import { services, type DemoService } from '@/services';
import { space } from '@/theme';

import { ChangeError, Padded, RowGroup } from './parts';

export function DemoToolsScreen({ groupId }: { groupId?: string }) {
  const { t } = useTranslation('safety');
  if (!APP.isDemo || !services.demo) return <Screen padded={false}><StateMessage title={t('demoTools.unavailable')} /></Screen>;
  return <Tools demo={services.demo} groupId={groupId} />;
}

function Tools({ demo, groupId }: { demo: DemoService; groupId?: string }) {
  const { t } = useTranslation('safety');
  const client = useQueryClient();
  const session = useSession();
  const [controls, setControls] = useState(() => demo.getControls());
  const reset = useMutation({
    mutationFn: async () => { await demo.reset(); await clearDeviceData(); },
    onSuccess: async () => { await forgetAccount(client); router.dismissTo('/'); },
  });

  const change = (part: Partial<typeof controls>) => {
    const next = { ...controls, ...part };
    demo.setControls(next);
    setControls(next);
    // Load again, so screens that already failed or waited show the effect of the new choice.
    void client.invalidateQueries();
  };

  const onReset = async () => {
    const sure = await confirm({
      title: t('demoTools.confirmTitle'),
      message: t('demoTools.confirmBody'),
      confirmLabel: t('demoTools.reset'),
      destructive: true,
    });
    if (sure) reset.mutate();
  };

  return (
    <Screen padded={false}>
      <RowGroup first title={t('demoTools.connectionTitle')}>
        <SwitchRow
          title={t('demoTools.fail')}
          detail={t('demoTools.failDetail')}
          value={controls.failRequests}
          onChange={(failRequests) => change({ failRequests })}
        />
        <SwitchRow
          title={t('demoTools.slow')}
          detail={t('demoTools.slowDetail')}
          value={controls.slow}
          onChange={(slow) => change({ slow })}
        />
      </RowGroup>

      <Padded top={space.xxl}>
        <Text variant="heading">{t('demoTools.requestTitle')}</Text>
        <Text color="textMuted">{t('demoTools.requestBody')}</Text>
        {session.data?.hasProfile
          ? <IncomingRequest demo={demo} groupId={groupId} />
          : <Text>{t('demoTools.noProfile')}</Text>}
      </Padded>

      <Padded top={space.xxl}>
        <Text variant="heading">{t('demoTools.resetTitle')}</Text>
        <Text color="textMuted">{t('demoTools.resetBody')}</Text>
        <ChangeError error={reset.error} />
        <Button kind="destructive" label={t('demoTools.reset')} loading={reset.isPending} onPress={() => void onReset()} />
      </Padded>
    </Screen>
  );
}

function IncomingRequest({ demo, groupId }: { demo: DemoService; groupId?: string }) {
  const { t } = useTranslation('safety');
  const trips = useTrips();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: async (group: GroupView) => ({ group, sent: await demo.sendIncomingRequest(group.id) }),
  });

  const choose = (id: string) => {
    setChosenId(id);
    send.reset();
  };

  return (
    <QueryView query={trips}>
      {(all) => {
        const groups = all.flatMap(({ group }) => (group?.viewer.kind === 'organizer' ? [group] : []));
        const chosen = groups.find((g) => g.id === (chosenId ?? groupId)) ?? groups[0];
        if (!chosen) {
          return (
            <>
              <Notice title={t('demoTools.noGroupsTitle')} body={t('demoTools.noGroupsBody')} />
              <Button kind="secondary" label={t('demoTools.findConcert')} onPress={() => router.dismissTo('/')} />
            </>
          );
        }
        return (
          <View style={{ gap: space.md }}>
            <RadioGroup
              label={t('demoTools.chooseGroup')}
              options={groups.map((g) => ({ value: g.id, label: g.name, hint: g.concert.name }))}
              value={chosen.id}
              onChange={choose}
            />
            <ChangeError error={send.error} />
            {send.data && !send.data.sent ? <Notice tone="warning" body={t('demoTools.nobody')} /> : null}
            {send.data?.sent ? (
              <Notice tone="success" title={t('demoTools.sentTitle', { name: send.data.group.name })}>
                <Button
                  kind="secondary"
                  inline
                  label={t('demoTools.openGroup')}
                  onPress={() => router.push({ pathname: '/group/[id]', params: { id: chosen.id } })}
                />
              </Notice>
            ) : null}
            <Button label={t('demoTools.send')} loading={send.isPending} onPress={() => send.mutate(chosen)} />
          </View>
        );
      }}
    </QueryView>
  );
}
