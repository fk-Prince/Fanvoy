import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { Button, Notice, Screen, Text } from '@/components/ui';
import { confirm } from '@/lib/dialogs';
import { space } from '@/theme';

import { Advice } from './parts';

/** Reads no data, so it works offline and signed out. */
export function EmergencyScreen() {
  const { t } = useTranslation('safety');
  const [callFailed, setCallFailed] = useState(false);

  const onCall = async () => {
    const sure = await confirm({ title: t('emergency.confirmTitle'), message: t('emergency.confirmBody'), confirmLabel: t('emergency.call') });
    if (!sure) return;
    setCallFailed(false);
    Linking.openURL('tel:112').catch(() => setCallFailed(true));
  };

  return (
    <Screen footer={(
      <>
        {callFailed ? <Notice tone="error" title={t('emergency.callFailedTitle')} body={t('emergency.callFailedBody')} /> : null}
        <Button icon="phone" label={t('emergency.call')} onPress={() => void onCall()} />
      </>
    )}>
      <View style={{ gap: space.xl }}>
        <View style={{ gap: space.sm }}>
          <Text variant="title">{t('emergency.leadTitle')}</Text>
          <Text>{t('emergency.leadBody')}</Text>
        </View>
        <Advice title={t('emergency.numberTitle')} paragraphs={[t('emergency.numberBody')]} />
        <Advice
          title={t('emergency.thereTitle')}
          paragraphs={[t('emergency.there.leave'), t('emergency.there.staff'), t('emergency.there.crowd'), t('emergency.there.lost')]}
        />
        <Advice title={t('emergency.afterTitle')} paragraphs={[t('emergency.afterBody')]} />
        <Advice
          title={t('emergency.beforeTitle')}
          paragraphs={[t('emergency.before.share'), t('emergency.before.save'), t('emergency.before.home')]}
        />
      </View>
    </Screen>
  );
}
