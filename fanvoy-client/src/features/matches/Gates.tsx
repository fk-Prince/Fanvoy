import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { StateMessage, Text } from '@/components/ui';
import type { ConcertView, GroupView } from '@/domain/models';
import { venueDate } from '@/domain/time';
import { useLocale } from '@/i18n';
import type { ErrorCode } from '@/services/types';
import { space } from '@/theme';

const GATES = ['plan_required', 'not_signed_in', 'profile_required', 'concert_closed', 'already_in_group'] as const;
export type Gate = (typeof GATES)[number];

/**
 * Errors that are really a missing step, with somewhere better to go than "Try again". The first three steps lead to
 * the matches by themselves, so they replace this screen: otherwise it would stay behind as a second copy.
 */
export const asGate = (code: ErrorCode | null): Gate | null => GATES.find((g) => g === code) ?? null;

export function GateMessage({ gate, concertId }: { gate: Gate; concertId: string }) {
  const { t } = useTranslation(['matches', 'common']);
  const concert = { id: concertId };
  switch (gate) {
    case 'plan_required':
      return <StateMessage title={t('needs.planTitle')} body={t('needs.planBody')} action={{
        kind: 'primary', label: t('needs.planAction'), onPress: () => router.replace({ pathname: '/concert/[id]/plan', params: concert }),
      }} />;
    case 'not_signed_in':
      return <StateMessage title={t('needs.signInTitle')} body={t('needs.signInBody')} action={{
        kind: 'primary', label: t('needs.signInAction'), onPress: () => router.replace({ pathname: '/welcome', params: { next: concertId } }),
      }} />;
    case 'profile_required':
      return <StateMessage title={t('needs.profileTitle')} body={t('needs.profileBody')} action={{
        kind: 'primary', label: t('needs.profileAction'), onPress: () => router.replace({ pathname: '/profile-setup', params: { next: concertId } }),
      }} />;
    case 'concert_closed':
      return <StateMessage title={t('needs.closedTitle')} body={t('common:errors.concert_closed')} action={{
        label: t('needs.closedAction'), onPress: () => router.dismissTo({ pathname: '/concert/[id]', params: concert }),
      }} />;
    case 'already_in_group':
      return <StateMessage title={t('already.unnamedTitle')} body={t('already.body')} action={{
        kind: 'primary', label: t('already.trips'), onPress: () => router.dismissTo('/trips'),
      }} />;
  }
}

export function AlreadyInGroup({ group }: { group: GroupView }) {
  const { t } = useTranslation('matches');
  return (
    <StateMessage title={t('already.title', { group: group.name })} body={t('already.body')} action={{
      kind: 'primary', label: t('already.open'), onPress: () => router.navigate({ pathname: '/group/[id]', params: { id: group.id } }),
    }} />
  );
}

export function ConcertHeading({ concert }: { concert: ConcertView }) {
  const { t } = useTranslation('matches');
  const locale = useLocale();
  return (
    <View style={{ paddingHorizontal: space.screen, gap: space.sm }}>
      <Text variant="title">{concert.name}</Text>
      <Text>{t('concertLine', { city: concert.venue.city, date: venueDate(concert.startsAt, concert.venue.timeZone, locale) })}</Text>
    </View>
  );
}
