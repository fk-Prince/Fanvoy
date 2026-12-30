import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, Notice, QueryView, Screen, StateMessage, Tag, Text } from '@/components/ui';
import { dateInZone, localToday } from '@/domain/time';
import { usePhones, useSession, useSignOutEverywhere, useSignOutOtherPhones } from '@/hooks/queries';
import { useLocale } from '@/i18n';
import { confirm } from '@/lib/dialogs';
import type { SignedInPhone } from '@/services';
import { space } from '@/theme';

import { deviceZone, shortDate } from '../chat/time';
import { leaveToWelcome } from './leaveToWelcome';
import { ChangeError, Padded, RowGroup } from './parts';

/** Where the account is signed in, and a way to end that on phones that are lost, sold or not theirs. */
export function PhonesScreen() {
  const { t } = useTranslation('safety');
  const session = useSession();
  const phones = usePhones(!!session.data);
  const others = useSignOutOtherPhones();
  const everywhere = useSignOutEverywhere();
  const busy = others.isPending || everywhere.isPending;

  const signOutOthers = async () => {
    const sure = await confirm({ title: t('phones.othersTitle'), message: t('phones.othersBody'), confirmLabel: t('phones.confirm') });
    if (sure) others.mutate();
  };
  const signOutAll = async () => {
    const sure = await confirm({ title: t('phones.allTitle'), message: t('phones.allBody'), confirmLabel: t('phones.confirm'), destructive: true });
    // Awaited there because this screen disappears with the session.
    if (sure) await leaveToWelcome(() => everywhere.mutateAsync());
  };

  if (session.data === undefined) return <Screen padded={false}><QueryView query={session}>{() => null}</QueryView></Screen>;
  if (session.data === null) {
    return (
      <Screen padded={false}>
        <StateMessage
          icon="person"
          title={t('phones.signedOut')}
          action={{ label: t('profile.signIn'), kind: 'primary', onPress: () => router.navigate('/welcome') }}
        />
      </Screen>
    );
  }
  return (
    <Screen padded={false}>
      <QueryView query={phones}>
        {(list) => (
          <>
            <Padded><Text color="textMuted">{t('phones.intro')}</Text></Padded>
            <View style={{ marginTop: space.lg }}>
              <RowGroup first>{list.map((phone) => <Phone key={phone.id} phone={phone} />)}</RowGroup>
            </View>
            <Padded top={space.section}>
              <ChangeError error={others.error ?? everywhere.error} />
              {others.isSuccess ? <Notice tone="success" body={t('phones.othersDone')} /> : null}
              {list.some((phone) => !phone.isCurrent) ? (
                <Button
                  kind="secondary" label={t('phones.others')} loading={others.isPending} disabled={busy}
                  onPress={() => void signOutOthers()}
                />
              ) : null}
              <Button
                kind="destructive" label={t('phones.all')} loading={everywhere.isPending} disabled={busy}
                onPress={() => void signOutAll()}
              />
            </Padded>
          </>
        )}
      </QueryView>
    </Screen>
  );
}

function Phone({ phone: { name, createdAt, lastUsedAt, isCurrent } }: { phone: SignedInPhone }) {
  const { t } = useTranslation('safety');
  const locale = useLocale();
  const day = (instant: string) => shortDate(dateInZone(instant, deviceZone()), localToday(), locale);
  return (
    <View accessible style={styles.phone}>
      <Text variant="strong">{name.trim() || t('phones.unnamed')}</Text>
      {isCurrent ? <Tag label={t('phones.current')} tone="success" /> : null}
      <Text variant="small" color="textMuted">{t('phones.since', { date: day(createdAt) })}</Text>
      {lastUsedAt && !isCurrent ? <Text variant="small" color="textMuted">{t('phones.lastUsed', { date: day(lastUsedAt) })}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  phone: { paddingHorizontal: space.screen, paddingVertical: space.lg, gap: space.sm, alignItems: 'flex-start' },
});
