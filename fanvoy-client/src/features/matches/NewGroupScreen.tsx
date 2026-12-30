import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Loading, Notice, QueryView, Screen } from '@/components/ui';
import { GROUP_RULES } from '@/config/matching';
import { useConcert, useCreateGroup, useMyPlan, useTrips } from '@/hooks/queries';
import { errorCode } from '@/lib/errors';

import { AlreadyInGroup, asGate, GateMessage, type Gate } from './Gates';
import { GroupForm } from './GroupForm';

export function NewGroupScreen({ concertId }: { concertId: string }) {
  const { t } = useTranslation('matches');
  const concert = useConcert(concertId);
  const plan = useMyPlan(concertId);
  const trips = useTrips();
  const create = useCreateGroup(concertId);

  // The new group shows up in the trips just before this screen is replaced by its page.
  const creating = create.isPending || create.isSuccess;
  const trip = trips.data?.find((x) => x.concert.id === concertId);
  const requests = creating ? 0 : trip?.openRequests.length ?? 0;

  let gate: Gate | null = asGate(plan.error ? errorCode(plan.error) : null);
  if (concert.data && !concert.data.joinable.ok) gate = 'concert_closed';
  else if (plan.data === null) gate = 'plan_required';

  if (trip?.group && !creating) return <Screen padded={false}><AlreadyInGroup group={trip.group} /></Screen>;
  if (gate) return <Screen padded={false}><GateMessage gate={gate} concertId={concertId} /></Screen>;
  if (!concert.data) return <Screen padded={false}><QueryView query={concert}>{() => null}</QueryView></Screen>;
  if (plan.data === undefined) return <Screen padded={false}><QueryView query={plan}>{() => null}</QueryView></Screen>;
  if (trips.isPending) return <Screen padded={false}><Loading /></Screen>;

  return (
    <GroupForm
      initial={{
        name: t('form.defaultName', { city: concert.data.venue.city }).slice(0, 60),
        maximumMembers: GROUP_RULES.maximumMembers,
      }}
      submitLabel={t('form.create')}
      pending={creating}
      error={create.error}
      onSubmit={(values) => create.mutate(values, {
        onSuccess: (group) => router.replace({ pathname: '/group/[id]', params: { id: group.id } }),
      })}>
      {requests > 0 ? <Notice body={t('form.cancelsRequests', { count: requests })} /> : null}
    </GroupForm>
  );
}
