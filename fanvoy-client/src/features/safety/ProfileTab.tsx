import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Avatar, Button, QueryView, Row, Screen, TabHeader, Text } from '@/components/ui';
import { useMyProfile, useSession } from '@/hooks/queries';
import { displayName, useLocale } from '@/i18n';
import { space } from '@/theme';

import { Padded, RowGroup } from './parts';
import { SignOut } from './SignOut';

export function ProfileTab() {
  const { t } = useTranslation(['safety', 'common']);
  const session = useSession();
  return (
    <Screen topInset padded={false}>
      <View style={{ paddingHorizontal: space.screen, marginBottom: space.xl }}><TabHeader title={t('common:tabs.profile')} /></View>
      <QueryView query={session}>
        {(current) => {
          if (current?.hasProfile) return <MyProfile userId={current.userId} />;
          return current ? (
            <Invitation
              title={t('profile.unfinishedTitle')}
              body={t('profile.unfinishedBody')}
              action={t('profile.unfinishedAction')}
              onPress={() => router.push('/profile-setup')}
            />
          ) : (
            <Invitation
              title={t('profile.signedOutTitle')}
              body={t('profile.signedOutBody')}
              action={t('profile.signIn')}
              onPress={() => router.push('/welcome')}
            />
          );
        }}
      </QueryView>
      {/* Outside the query, so help stays reachable while loading, offline or after an error. */}
      <SafetyRows signedIn={!!session.data?.hasProfile} />
      {session.data ? <SignOut /> : null}
    </Screen>
  );
}

function Invitation({ title, body, action, onPress }: { title: string; body: string; action: string; onPress: () => void }) {
  return (
    <Padded>
      <Text variant="title">{title}</Text>
      <Text>{body}</Text>
      <View style={{ marginTop: space.sm }}><Button label={action} onPress={onPress} /></View>
    </Padded>
  );
}

function MyProfile({ userId }: { userId: string }) {
  const { t } = useTranslation('safety');
  const locale = useLocale();
  const profile = useMyProfile();
  return (
    <QueryView query={profile} banner={false}>
      {(me) => me ? (
        <>
          <View style={{ paddingHorizontal: space.screen, flexDirection: 'row', alignItems: 'center', gap: space.lg, marginBottom: space.lg }}>
            <Avatar name={me.displayName} photoUri={me.photoUri} size={72} />
            <View style={{ flex: 1, gap: space.sm }}>
              <Text variant="title">{me.displayName}</Text>
              <Text color="textMuted">
                {me.homeCountry
                  ? t('profile.place', { city: me.homeCity, country: displayName('region', me.homeCountry, locale) })
                  : me.homeCity}
              </Text>
            </View>
          </View>
          <RowGroup first>
            <Row
              title={t('profile.seeAsOthers')}
              detail={t('profile.seeAsOthersDetail')}
              onPress={() => router.push({ pathname: '/user/[id]', params: { id: userId } })}
            />
            <Row title={t('profile.edit')} detail={t('profile.editDetail')} onPress={() => router.push('/profile-setup')} />
          </RowGroup>
        </>
      ) : null}
    </QueryView>
  );
}

function SafetyRows({ signedIn }: { signedIn: boolean }) {
  const { t } = useTranslation('safety');
  return (
    <RowGroup title={t('profile.safety')}>
      <Row icon="phone" title={t('emergency.title')} detail={t('emergency.rowDetail')} onPress={() => router.push('/settings/emergency')} />
      <Row icon="people" title={t('rules.title')} detail={t('rules.rowDetail')} onPress={() => router.push('/settings/rules')} />
      {signedIn ? (
        <Row
          icon="flag"
          title={t('report.rowTitle')}
          detail={t('report.rowDetail')}
          onPress={() => router.push({ pathname: '/report', params: { targetType: 'app' } })}
        />
      ) : null}
      <Row
        icon="settings"
        title={t('settings.title')}
        detail={signedIn ? t('settings.rowDetail') : t('settings.rowDetailSignedOut')}
        onPress={() => router.push('/settings')}
      />
    </RowGroup>
  );
}
