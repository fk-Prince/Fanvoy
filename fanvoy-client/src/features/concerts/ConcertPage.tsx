import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Appear } from '@/components/motion';
import { Button, Notice, QueryView, Screen, Section, StateMessage, Text } from '@/components/ui';
import { APP } from '@/config/app';
import type { ConcertView } from '@/domain/models';
import { useConcert } from '@/hooks/queries';
import { displayName, useLocale } from '@/i18n';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

import { ConcertActions } from './ConcertActions';
import { headlineSizes } from './headline';
import { PullToRefresh, usePullToRefresh } from './PullToRefresh';
import { FanSections, UncheckedNotice } from './FanConcert';
import { concertState, useConcertText, type ConcertState } from './useConcertText';

export function ConcertPage({ id }: { id: string }) {
  const concert = useConcert(id);
  const pull = usePullToRefresh(concert.refetch);
  // A refetch keeps the last data beside its error, so a concert that is gone must win over what was loaded before.
  const gone = !!concert.error && errorCode(concert.error) === 'not_found';
  return (
    <Screen
      footer={concert.data && !gone ? <ConcertActions concert={concert.data} /> : undefined}
      padded={false}
      refreshControl={<PullToRefresh {...pull} />}>
      {gone ? <NotFound /> : <QueryView query={concert}>{(data) => <ConcertDetails concert={data} />}</QueryView>}
    </Screen>
  );
}

/** Trying again would not bring it back, so this leads to the other concerts. */
function NotFound() {
  const { t } = useTranslation('concerts');
  return (
    <StateMessage
      icon="info"
      title={t('notFound.title')}
      body={t('notFound.body')}
      action={{ label: t('notFound.action'), kind: 'primary', onPress: () => router.dismissTo('/') }}
    />
  );
}

function ConcertDetails({ concert }: { concert: ConcertView }) {
  const { t } = useTranslation('concerts');
  const { time, isSpan, ownTime } = useConcertText(concert);
  const state = concertState(concert);
  return (
    <View style={styles.page}>
      <Appear><Headline concert={concert} /></Appear>
      <Appear index={1}>
        {state ? (
          <View style={styles.notices}>
            <StateNotice state={state} />
            {/* The notice about the check already says that a fan added it. */}
            {concert.unchecked && state !== 'checking' ? <UncheckedNotice concert={concert} /> : null}
          </View>
        ) : null}

        <View style={styles.facts}>
          {concert.venue.name ? <Text variant="heading" accessibilityRole="text">{concert.venue.name}</Text> : null}
          <Text>{t(isSpan ? 'page.festivalStartsAt' : 'page.startsAt', { time })}</Text>
          {ownTime && concert.joinable.ok ? <Text color="textMuted">{t('page.yourTime', ownTime)}</Text> : null}
          {concert.officialUrl ? <OfficialLink url={concert.officialUrl} /> : null}
        </View>

        {concert.kind === 'festival' ? (
          <Section title={t('page.lineUp')}>
            <View style={styles.lineUp}>
              {concert.artists.map((artist) => (
                <Text key={artist.id} variant="heading" accessibilityRole="text">{artist.name}</Text>
              ))}
            </View>
          </Section>
        ) : null}

        {concert.joinable.ok ? (
          <Section title={t('page.fans')}>
            <View style={{ gap: space.sm }}>
              <Text>{t('page.going', { count: concert.goingCount })}</Text>
              {concert.openGroupCount !== null ? <Text>{t('page.groups', { count: concert.openGroupCount })}</Text> : null}
              {APP.isDemo ? <Text variant="small" color="textMuted" style={styles.demo}>{t('page.demoNote')}</Text> : null}
            </View>
          </Section>
        ) : null}

        <FanSections concert={concert} />
      </Appear>
    </View>
  );
}

/** Name, city and date carry the page through size and space alone. */
function Headline({ concert }: { concert: ConcertView }) {
  const { t } = useTranslation('concerts');
  const locale = useLocale();
  const { width, fontScale } = useWindowDimensions();
  const { date } = useConcertText(concert);
  const sizes = headlineSizes(concert.name, width - 2 * space.screen, fontScale);
  const { city } = concert.venue;
  const country = displayName('region', concert.venue.country, locale);
  return (
    <View style={styles.headline}>
      <Text variant="display" textBreakStrategy="balanced" style={sizes.name}>{concert.name}</Text>
      <View style={{ gap: space.sm }}>
        <Text variant="title" accessibilityRole="text" style={sizes.second}>
          {city === country ? city : t('cityAndCountry', { city, country })}
        </Text>
        <Text variant="title" accessibilityRole="text" style={sizes.second}>{date}</Text>
      </View>
    </View>
  );
}

function StateNotice({ state }: { state: Exclude<ConcertState, null> }) {
  const { t } = useTranslation('concerts');
  if (state === 'cancelled') return <Notice tone="error" title={t('notice.cancelledTitle')} body={t('notice.cancelledBody')} />;
  if (state === 'postponed') return <Notice tone="warning" title={t('notice.postponedTitle')} body={t('notice.postponedBody')} />;
  if (state === 'checking') return <Notice tone="warning" title={t('notice.checkingTitle')} body={t('notice.checkingBody')} />;
  if (state === 'past') return <Notice title={t('notice.pastTitle')} body={t('notice.pastBody')} />;
  return null;
}

function OfficialLink({ url }: { url: string }) {
  const { t } = useTranslation('concerts');
  const [failed, setFailed] = useState(false);
  const browsing = useRef(false);
  const open = async () => {
    // iOS rejects a second page while one is open, so a double tap would report a failure.
    if (browsing.current) return;
    browsing.current = true;
    setFailed(false);
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      setFailed(true);
    }
    browsing.current = false;
  };
  return (
    <View style={styles.link}>
      <Button
        inline
        kind="secondary"
        icon="external"
        label={t('page.official')}
        accessibilityHint={t('page.officialHint')}
        onPress={() => void open()}
      />
      {failed ? <Notice tone="error" body={t('page.officialError')} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.screen, paddingTop: space.lg },
  headline: { gap: space.xl },
  notices: { marginTop: space.xl, gap: space.lg },
  facts: { marginTop: space.xxxl, gap: space.sm },
  link: { marginTop: space.lg, gap: space.md },
  lineUp: { gap: space.sm },
  demo: { marginTop: space.xs },
});
