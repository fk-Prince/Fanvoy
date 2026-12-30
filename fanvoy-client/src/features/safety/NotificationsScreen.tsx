import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { Button, Notice, QueryView, Screen, SwitchRow } from '@/components/ui';
import { APP } from '@/config/app';
import { usePushStatus, useTurnOnPush } from '@/hooks/queries';
import { space } from '@/theme';

import { ChangeError, Padded, RowGroup } from './parts';
import { useSettingsEditor } from './useSettingsEditor';

const CHOICES = ['requests', 'messages', 'concertChanges'] as const;

export function NotificationsScreen() {
  const { t } = useTranslation('safety');
  const { query, settings, change, error } = useSettingsEditor();
  return (
    <Screen padded={false}>
      <View style={{ marginBottom: space.lg }}>
        <Padded>
          {APP.isDemo ? <Notice title={t('notifications.demoTitle')} body={t('notifications.demoBody')} /> : <OnThisPhone />}
        </Padded>
      </View>
      <QueryView query={query}>
        {(saved) => {
          const { notifications } = settings ?? saved;
          return (
            <>
              <RowGroup first>
                {CHOICES.map((choice) => (
                  <SwitchRow
                    key={choice}
                    title={t(`notifications.${choice}`)}
                    detail={t(`notifications.${choice}Detail`)}
                    value={notifications[choice]}
                    onChange={(on) => change({ notifications: { ...notifications, [choice]: on } })}
                  />
                ))}
              </RowGroup>
              <Padded><ChangeError error={error} /></Padded>
            </>
          );
        }}
      </QueryView>
    </Screen>
  );
}

/** Whether this phone may show notifications. It asks only after a tap here, never by itself. */
function OnThisPhone() {
  const { t } = useTranslation('safety');
  const status = usePushStatus().data;
  const turnOn = useTurnOnPush();
  switch (status) {
    case 'ask':
      return (
        <>
          <Notice title={t('notifications.askTitle')} body={t('notifications.askBody')}>
            <View style={{ marginTop: space.sm }}>
              <Button inline label={t('notifications.askAction')} loading={turnOn.isPending} onPress={() => turnOn.mutate()} />
            </View>
          </Notice>
          <ChangeError error={turnOn.error} />
        </>
      );
    case 'denied':
      return (
        <Notice title={t('notifications.deniedTitle')} body={t('notifications.deniedBody')}>
          <View style={{ marginTop: space.sm }}>
            <Button kind="secondary" inline label={t('notifications.openSettings')} onPress={() => void Linking.openSettings().catch(() => undefined)} />
          </View>
        </Notice>
      );
    case 'expo_go': return <Notice title={t('notifications.expoGoTitle')} body={t('notifications.expoGoBody')} />;
    case 'unavailable': return <Notice body={t('notifications.unavailableBody')} />;
    default: return <ChangeError error={turnOn.error} />;
  }
}
