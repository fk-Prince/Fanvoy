import { router } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Notice, OfflineBanner, Row, Screen } from '@/components/ui';
import { APP } from '@/config/app';
import type { Settings } from '@/domain/models';
import { useBlocked, useHasPassword, useMyProfile, useSession, useSettings } from '@/hooks/queries';
import { useContactUs } from '@/hooks/useContactUs';
import { useIsOffline } from '@/hooks/useIsOffline';
import { notify } from '@/lib/dialogs';
import { services } from '@/services';
import { space, useThemeChoice } from '@/theme';

import { currencyName } from './currencyName';
import { Padded, RowGroup } from './parts';
import { SignOut } from './SignOut';

const countOn = (choices: Record<string, boolean>) => Object.values(choices).filter(Boolean).length;

/** A menu: every row works even when its current value could not be loaded. */
export function SettingsScreen() {
  const { t, i18n } = useTranslation(['safety', 'common']);
  const offline = useIsOffline();
  const session = useSession();
  const query = useSettings();
  const settings = query.data;
  const hasProfile = !!session.data?.hasProfile;
  const contact = useContactUs();
  const theme = useThemeChoice((state) => state.choice);

  const openPage = (url: string) => {
    openBrowserAsync(url).catch(() => notify(t('settings.linkFailedTitle'), t('settings.linkFailedBody')));
  };

  return (
    <Screen padded={false}>
      {offline ? <OfflineBanner /> : null}
      {query.error && !settings ? (
        <View style={{ marginBottom: space.xl }}>
          <Padded>
            <Notice tone="warning" body={t('settings.loadFailed')}>
              <Button kind="quiet" inline label={t('common:actions.retry')} onPress={() => void query.refetch()} />
            </Notice>
          </Padded>
        </View>
      ) : null}

      <RowGroup first title={t('settings.safety')}>
        <Row title={t('emergency.title')} detail={t('emergency.rowDetail')} onPress={() => router.push('/settings/emergency')} />
        <Row title={t('rules.title')} detail={t('rules.rowDetail')} onPress={() => router.push('/settings/rules')} />
        <Row
          title={t('report.rowTitle')}
          detail={t('report.rowDetail')}
          onPress={() => router.push({ pathname: '/report', params: { targetType: 'app' } })}
        />
        {hasProfile ? <BlockedRow /> : null}
        {hasProfile ? <VerificationRow /> : null}
      </RowGroup>

      <RowGroup title={t('settings.choices')}>
        {hasProfile ? <PrivacyRow settings={settings} /> : null}
        {hasProfile ? <NotificationsRow settings={settings} /> : null}
        <Row title={t('appearance.title')} detail={t(`appearance.${theme}`)} onPress={() => router.push('/settings/appearance')} />
        <Row
          title={t('language.title')}
          detail={settings ? t(`language.${settings.language}`) : undefined}
          onPress={() => router.push('/settings/language')}
        />
        <Row
          title={t('currency.title')}
          detail={settings
            ? t('currency.value', { name: currencyName(settings.currency, i18n.language), code: settings.currency })
            : undefined}
          onPress={() => router.push('/settings/currency')}
        />
      </RowGroup>

      <RowGroup title={t('settings.about')}>
        <Row title={t('settings.terms')} detail={t('settings.opensBrowser')} onPress={() => openPage(APP.links.terms)} />
        <Row title={t('settings.privacyPolicy')} detail={t('settings.opensBrowser')} onPress={() => openPage(APP.links.privacy)} />
        <Row title={contact.label} detail={contact.hint} onPress={contact.open} />
        <Row title={t('settings.mapData')} detail={t('common:map.credit')} onPress={() => openPage(APP.map.creditUrl)} />
        {APP.isDemo && services.demo ? (
          <Row title={t('demoTools.title')} detail={t('demoTools.rowDetail')} onPress={() => router.push('/settings/demo')} />
        ) : null}
      </RowGroup>

      {session.data ? <AccountRows /> : null}
    </Screen>
  );
}

function BlockedRow() {
  const { t } = useTranslation('safety');
  const { data } = useBlocked();
  const detail = data && (data.length === 0 ? t('blocked.none') : t('blocked.count', { count: data.length }));
  return <Row title={t('blocked.title')} detail={detail} onPress={() => router.push('/settings/blocked')} />;
}

function VerificationRow() {
  const { t } = useTranslation('safety');
  const { data } = useMyProfile();
  return (
    <Row
      title={t('verification.title')}
      detail={data ? t(`verification.${data.verification}`) : undefined}
      onPress={() => router.push('/settings/verification')}
    />
  );
}

function PrivacyRow({ settings }: { settings: Settings | undefined }) {
  const { t } = useTranslation('safety');
  const shown = settings && countOn(settings.privacy);
  const detail = shown === undefined ? undefined
    : shown === 0 ? t('privacy.noneShown') : shown === 3 ? t('privacy.all') : t('privacy.some', { count: shown });
  return <Row title={t('privacy.title')} detail={detail} onPress={() => router.push('/settings/privacy')} />;
}

function NotificationsRow({ settings }: { settings: Settings | undefined }) {
  const { t } = useTranslation('safety');
  const on = settings && countOn(settings.notifications);
  const detail = on === undefined ? undefined
    : on === 0 ? t('notifications.noneOn')
      : on === 3 ? t(APP.isDemo ? 'notifications.all' : 'notifications.onAll')
        : APP.isDemo ? t('notifications.some', { count: on }) : t('notifications.onSome', { count: on });
  return <Row title={t('notifications.title')} detail={detail} onPress={() => router.push('/settings/notifications')} />;
}

function AccountRows() {
  const { t } = useTranslation('safety');
  // Until that is known, nearly every account has one. The page itself asks again.
  const isWithout = useHasPassword(true).data === false;
  return (
    <>
      <RowGroup title={t('settings.account')}>
        <Row
          title={t(isWithout ? 'password.set' : 'password.change')}
          detail={t(isWithout ? 'password.setDetail' : 'password.changeDetail')}
          onPress={() => router.push('/settings/password')}
        />
        {/* The demo has no list of phones. */}
        {services.auth.phones ? (
          <Row title={t('phones.title')} detail={t('phones.rowDetail')} onPress={() => router.push('/settings/phones')} />
        ) : null}
        {APP.accountDeletion ? (
          <Row title={t('deleteAccount.title')} detail={t('deleteAccount.rowDetail')} onPress={() => router.push('/settings/delete-account')} />
        ) : null}
      </RowGroup>
      <SignOut />
    </>
  );
}
