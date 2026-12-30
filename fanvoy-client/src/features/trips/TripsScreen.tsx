import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, ListItemMotion, MotionList, Skeleton } from '@/components/motion';
import { Button, Divider, QueryView, Screen, StateMessage, TabHeader, Text } from '@/components/ui';
import type { TripView } from '@/domain/models';
import { PullToRefresh, usePullToRefresh } from '@/features/concerts/PullToRefresh';
import { RowName } from '@/features/concerts/RowName';
import { StateTag } from '@/features/concerts/StateTag';
import { concertState } from '@/features/concerts/useConcertText';
import { useConcertDates } from '@/features/plan/useConcertDates';
import { useSession, useTrips } from '@/hooks/queries';
import { useIsOffline } from '@/hooks/useIsOffline';
import { space, useColors } from '@/theme';

const isOver = (trip: TripView) => concertState(trip.concert) === 'past';

export function TripsScreen() {
  const { t } = useTranslation(['plan', 'common']);
  const session = useSession();
  const hasProfile = !!session.data?.hasProfile;
  const trips = useTrips(hasProfile);
  const offline = useIsOffline();
  const waiting = !offline && ((!session.error && session.data === undefined) || (hasProfile && !trips.error && !trips.data));
  const insets = useSafeAreaInsets();
  const pull = usePullToRefresh(trips.refetch);
  const find = { label: t('trips.find'), onPress: () => router.navigate('/'), kind: 'primary' as const };

  return (
    <Screen topInset padded={false} refreshControl={hasProfile ? <PullToRefresh {...pull} progressViewOffset={insets.top} /> : undefined}>
      <View style={styles.title}><TabHeader title={t('common:tabs.trips')} /></View>
      <MotionList ids={hasProfile ? trips.data?.map((trip) => trip.concert.id) : undefined}>
        {waiting ? <Skeleton rows={3} /> : hasProfile ? (
          <QueryView
            query={trips}
            isEmpty={(list) => list.length === 0}
            empty={<StateMessage title={t('trips.emptyTitle')} body={t('trips.emptyBody')} action={find} />}>
            {(list) => [...list.filter((trip) => !isOver(trip)), ...list.filter(isOver)].map((trip, index) => (
              <ListItemMotion key={trip.concert.id} id={trip.concert.id}>
                <Appear index={index}>
                  {index > 0 ? <Divider /> : null}
                  <TripRow trip={trip} />
                </Appear>
              </ListItemMotion>
            ))}
          </QueryView>
        ) : (
          <QueryView query={session}>
            {(signedIn) => (signedIn ? (
              <StateMessage
                title={t('trips.noProfileTitle')}
                body={t('trips.noProfileBody')}
                action={{ label: t('trips.finishProfile'), onPress: () => router.navigate('/profile-setup'), kind: 'primary' }}
              />
            ) : <StateMessage title={t('trips.signedOutTitle')} body={t('trips.signedOutBody')} action={find} />)}
          </QueryView>
        )}
      </MotionList>
    </Screen>
  );
}

/** One sentence for where the trip stands, and the screen that takes it further. */
function useStanding({ concert, group, openRequests }: TripView) {
  const { t } = useTranslation('plan');
  const toConcert = () => router.navigate({ pathname: '/concert/[id]', params: { id: concert.id } });
  const toMatches = () => router.navigate({ pathname: '/concert/[id]/matches', params: { id: concert.id } });
  const toGroup = (id: string) => () => router.navigate({ pathname: '/group/[id]', params: { id } });

  if (group) {
    const others = group.members.filter((m) => !m.isMe).length;
    return {
      sentence: others > 0 ? t('trips.inGroup', { group: group.name, count: others }) : t('trips.inGroupAlone', { group: group.name }),
      open: toGroup(group.id),
    };
  }
  if (!concert.joinable.ok) {
    return { sentence: concert.joinable.reason === 'checking' ? t('trips.noGroupChecking') : t('trips.noGroupClosed'), open: toConcert };
  }
  const asked = openRequests[0];
  if (asked) {
    return {
      sentence: t('trips.waiting', { group: asked.name, count: openRequests.length }),
      open: openRequests.length === 1 ? toGroup(asked.id) : toMatches,
    };
  }
  return { sentence: t('trips.noGroup'), open: toMatches };
}

function TripRow({ trip }: { trip: TripView }) {
  const { t } = useTranslation(['plan', 'concerts']);
  const colors = useColors();
  const { concert } = trip;
  const date = useConcertDates(concert);
  const { sentence, open } = useStanding(trip);
  const state = concertState(concert);
  const where = t('trips.where', { city: concert.venue.city, date });
  return (
    <View>
      <Pressable
        testID={`trip-${concert.id}`}
        accessibilityRole="button"
        accessibilityLabel={[concert.name, state && t(`concerts:state.${state}`), where, sentence].filter(Boolean).join('. ')}
        onPress={open}
        android_ripple={{ color: colors.divider }}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}>
        <RowName concert={concert} />
        {state ? <View style={styles.tag}><StateTag state={state} /></View> : null}
        <Text variant="strong">{where}</Text>
        <Text color="textMuted">{sentence}</Text>
      </Pressable>
      {state === 'postponed' ? (
        <View style={styles.postponed}>
          <Text>{t('trips.postponedBody')}</Text>
          <Button
            kind="secondary" inline icon="calendar" label={t('trips.checkDates')}
            accessibilityHint={concert.name}
            onPress={() => router.navigate({ pathname: '/concert/[id]/plan', params: { id: concert.id } })}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: space.screen, paddingBottom: space.sm },
  row: { paddingHorizontal: space.screen, paddingVertical: space.xl, gap: space.sm },
  tag: { marginBottom: space.xs },
  postponed: { paddingHorizontal: space.screen, paddingBottom: space.screen, gap: space.md },
});
