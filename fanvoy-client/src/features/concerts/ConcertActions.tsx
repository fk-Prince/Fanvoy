import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { Swap } from '@/components/motion';
import { Button, Notice, Text } from '@/components/ui';
import type { ConcertView } from '@/domain/models';
import { useMyPlan, useSession, useTrips } from '@/hooks/queries';
import { useErrorText } from '@/hooks/useErrorText';
import { space } from '@/theme';

const CLOSED = { cancelled: 'actions.closedCancelled', past: 'actions.closedPast', checking: 'actions.closedChecking' } as const;

/** The next step for this person: join, edit their plan, or the reason why joining is closed. */
export function ConcertActions({ concert }: { concert: ConcertView }) {
  const { t } = useTranslation(['concerts', 'common']);
  const errorText = useErrorText();
  const { id } = concert;
  const session = useSession();
  const hasProfile = !!session.data?.hasProfile;
  const plan = useMyPlan(id, hasProfile);
  const hasPlan = hasProfile && plan.data?.status === 'active';
  const trips = useTrips(hasPlan);
  const group = trips.data?.find((trip) => trip.concert.id === id)?.group ?? null;

  const toGroup = group ? (
    <Button
      kind="secondary"
      label={t('actions.myGroup')}
      onPress={() => router.navigate({ pathname: '/group/[id]', params: { id: group.id } })}
    />
  ) : null;

  if (!concert.joinable.ok) {
    return (
      <Swap state="closed" style={styles.actions}>
        <Text align="center">{t(CLOSED[concert.joinable.reason])}</Text>
        {toGroup}
      </Swap>
    );
  }

  const failed = session.isLoadingError ? session : hasProfile && plan.isLoadingError ? plan : null;
  if (failed) {
    return (
      <Swap state="failed" style={styles.actions}>
        <Notice tone="error" body={errorText(failed.error)} />
        <Button kind="secondary" label={t('common:actions.retry')} loading={failed.isFetching} onPress={() => void failed.refetch()} />
      </Swap>
    );
  }

  if (hasPlan) {
    return (
      <Swap state="plan" style={styles.actions}>
        <Button
          testID="edit-plan"
          label={t('actions.editPlan')}
          onPress={() => router.navigate({ pathname: '/concert/[id]/plan', params: { id } })}
        />
        {toGroup ?? (
          <Button
            kind="secondary"
            label={t('actions.findGroup')}
            loading={trips.isPending}
            onPress={() => router.navigate({ pathname: '/concert/[id]/matches', params: { id } })}
          />
        )}
      </Swap>
    );
  }

  const join = () => {
    if (!session.data) router.navigate({ pathname: '/welcome', params: { next: id } });
    else if (!hasProfile) router.navigate({ pathname: '/profile-setup', params: { next: id } });
    else router.navigate({ pathname: '/concert/[id]/plan', params: { id } });
  };
  return (
    <Swap state="join">
      <Button
        testID="im-going"
        label={t('actions.going')}
        accessibilityHint={!session.data ? t('actions.signInHint') : !hasProfile ? t('actions.profileHint') : undefined}
        loading={session.isPending || (hasProfile && plan.isPending)}
        onPress={join}
      />
    </Swap>
  );
}

const styles = StyleSheet.create({
  /** The same gap as the footer, which now holds a single child. */
  actions: { gap: space.md },
});
