import type { UseQueryResult } from '@tanstack/react-query';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Loading, QueryView, Screen, StateMessage } from '@/components/ui';
import type { ConcertView } from '@/domain/models';
import { useConcert, useMyPlan, useMyProfile, useSession, useSettings } from '@/hooks/queries';
import { space } from '@/theme';

import { ConcertHeading } from './ConcertHeading';
import { PlanForm } from './PlanForm';

type Loadable = Pick<UseQueryResult<unknown>, 'data' | 'error' | 'isPending' | 'refetch'>;

export function PlanScreen({ concertId }: { concertId: string }) {
  const session = useSession();
  // Just after signing in or saving a profile, the old answer can still be on screen while the new one loads.
  if (session.data === undefined || (!session.data?.hasProfile && session.isFetching)) return <Waiting query={session} />;
  if (session.data === null) return <Redirect href={{ pathname: '/welcome', params: { next: concertId } }} />;
  if (!session.data.hasProfile) return <Redirect href={{ pathname: '/profile-setup', params: { next: concertId } }} />;
  return <MyPlan concertId={concertId} />;
}

function MyPlan({ concertId }: { concertId: string }) {
  const concert = useConcert(concertId);
  const plan = useMyPlan(concertId);
  const profile = useMyProfile();
  const settings = useSettings();
  const queries = [concert, plan, profile, settings];

  // The form copies its starting answers once, so wait for fresh ones. After that, refreshes must not reset it.
  const [ready, setReady] = useState(false);
  const fresh = queries.every((q) => q.data !== undefined && (q.isFetchedAfterMount || !q.isFetching));
  if (fresh && !ready) setReady(true);

  const missing = queries.find((q) => q.data === undefined);
  if (missing) return <Waiting query={missing} />;
  if (!ready) return <Loading />;
  if (profile.data === null) return <Redirect href={{ pathname: '/profile-setup', params: { next: concertId } }} />;

  const { data: me } = profile;
  const { data: preferences } = settings;
  if (!me || !preferences) return <Loading />;
  const active = plan.data?.status === 'active' ? plan.data : null;
  return (
    <QueryView query={concert}>
      {(show) => (show.joinable.ok
        ? <PlanForm concert={show} plan={active} profile={me} settings={preferences} />
        : <Closed concert={show} reason={show.joinable.reason} />)}
    </QueryView>
  );
}

function Waiting({ query }: { query: Loadable }) {
  return <Screen padded={false}><QueryView query={query}>{() => <Loading />}</QueryView></Screen>;
}

function Closed({ concert, reason }: { concert: ConcertView; reason: 'cancelled' | 'past' | 'checking' }) {
  const { t } = useTranslation('plan');
  return (
    <Screen padded={false}>
      <View style={{ paddingHorizontal: space.screen }}><ConcertHeading concert={concert} /></View>
      <StateMessage
        icon="info"
        title={t(`closed.${reason}Title`)}
        body={t(`closed.${reason}Body`)}
        action={{ label: t('closed.action'), onPress: () => router.dismissTo('/'), kind: 'primary' }}
      />
    </Screen>
  );
}
