import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { Button, Notice, QueryView, Screen, Text } from '@/components/ui';
import { APP } from '@/config/app';
import type { User } from '@/domain/models';
import { useDemoVerification, useMyProfile, useStartVerification } from '@/hooks/queries';
import { notify } from '@/lib/dialogs';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

import { Advice, ChangeError } from './parts';

export function VerificationScreen() {
  return APP.isDemo ? <DemoCheck /> : <RealCheck />;
}

/** Never says that someone is verified: nothing in the demo checks anyone. */
function DemoCheck() {
  const { t } = useTranslation('safety');
  const profile = useMyProfile();
  const check = useDemoVerification();
  return (
    <Screen footer={profile.data?.verification === 'none' ? (
      <>
        <ChangeError error={check.error} />
        <Button label={t('verification.run')} loading={check.isPending} onPress={() => check.mutate()} />
      </>
    ) : undefined}>
      <QueryView query={profile}>
        {(me) => me ? (
          <View style={{ gap: space.xl }}>
            <Status verification={me.verification} />
            <Notice title={t('verification.explainTitle')} body={t('verification.explainBody')} />
            <Advice title={t('verification.whyTitle')} paragraphs={[t('verification.whyBody'), t('verification.careful')]} />
          </View>
        ) : null}
      </QueryView>
    </Screen>
  );
}

/** The check happens on the page of a specialist company, outside the app. The result arrives with the profile. */
function RealCheck() {
  const { t } = useTranslation('safety');
  const profile = useMyProfile();
  const start = useStartVerification();
  const unavailable = !!start.error && errorCode(start.error) === 'method_unavailable';
  const open = () => start.mutate(undefined, {
    onSuccess: (url) => {
      Linking.openURL(url).catch(() => notify(t('verification.openFailed')));
    },
  });
  const checked = profile.data?.verification === 'provider';
  return (
    <Screen footer={profile.data && !checked && !unavailable ? (
      <>
        <ChangeError error={start.error} />
        <Button label={t('verification.start')} loading={start.isPending} onPress={open} />
      </>
    ) : undefined}>
      <QueryView query={profile}>
        {(me) => me ? (
          <View style={{ gap: space.section }}>
            <Status verification={me.verification} />
            {unavailable ? <Notice title={t('verification.unavailableTitle')} body={t('verification.unavailableBody')} /> : null}
            {checked || unavailable ? null : <Advice title={t('verification.startTitle')} paragraphs={[t('verification.startBody')]} />}
            <Advice title={t('verification.whyTitle')} paragraphs={[t('verification.whyBodyReal')]} />
          </View>
        ) : null}
      </QueryView>
    </Screen>
  );
}

function Status({ verification }: { verification: User['verification'] }) {
  const { t } = useTranslation('safety');
  return (
    <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
      <Text variant="title">{t(`verification.${verification}`)}</Text>
      <Text>{t(`verification.${verification}Body`)}</Text>
    </View>
  );
}
