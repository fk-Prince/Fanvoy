import { router, useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Appear, ListItemMotion, MotionList, Skeleton } from '@/components/motion';
import { Button, Divider, QueryView, Screen, Section, StateMessage, Text } from '@/components/ui';
import type { GroupView, MatchReason, MatchSuggestion } from '@/domain/models';
import { useConcert, useSuggestions, useTrips } from '@/hooks/queries';
import { useIsOffline } from '@/hooks/useIsOffline';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

import { AcceptedAnswer, DeclinedAnswer } from './Answers';
import { useAskedGroups } from './askedGroups';
import { AlreadyInGroup, asGate, ConcertHeading, GateMessage } from './Gates';
import { GroupRow } from './GroupRow';
import { JoinSheet } from './JoinSheet';

export function MatchesScreen({ concertId }: { concertId: string }) {
  const { t } = useTranslation('matches');
  const suggestions = useSuggestions(concertId);
  const trips = useTrips();
  const concert = useConcert(concertId);
  const offline = useIsOffline();
  const focused = useIsFocused();
  const asked = useAskedGroups((s) => s.asked).filter((a) => a.concertId === concertId);
  const remember = useAskedGroups((s) => s.remember);
  const [asking, setAsking] = useState<GroupView | null>(null);

  const trip = trips.data?.find((x) => x.concert.id === concertId);
  const mine = trip?.group;
  const openRequests = trip?.openRequests;
  const heading = concert.data ?? trip?.concert;
  const gate = asGate(suggestions.error ? errorCode(suggestions.error) : null);

  // Requests sent from the group page or before a restart also deserve their answer here.
  useEffect(() => {
    openRequests?.forEach((g) => remember({ concertId, groupId: g.id }));
  }, [openRequests, concertId, remember]);

  const canStart = !mine && !gate && !trips.isPending && suggestions.data !== undefined;
  // With close matches on screen, joining comes first, so starting a group steps back and nothing in the list is pink.
  const hasClose = suggestions.data?.some((s) => s.isClose) ?? false;

  const listed = trips.isPending || mine || gate ? undefined
    : suggestions.data && [...(openRequests ?? []), ...suggestions.data.map((s) => s.group)].map((g) => g.id);

  let body;
  if (trips.isPending) body = <Skeleton />;
  else if (mine) body = <AlreadyInGroup group={mine} />;
  else if (gate) body = <GateMessage gate={gate} concertId={concertId} />;
  else if (!suggestions.data && !suggestions.error && !offline) body = <Skeleton />;
  else {
    body = (
      <QueryView query={suggestions}>
        {(list) => <Suggestions list={list} openRequests={openRequests ?? []} concertId={concertId} onAsk={setAsking} />}
      </QueryView>
    );
  }

  return (
    <>
      <Screen
        padded={false}
        footer={canStart ? (
          <Button
            kind={hasClose ? 'secondary' : 'primary'}
            label={t('start')}
            onPress={() => router.navigate({ pathname: '/concert/[id]/new-group', params: { id: concertId } })}
          />
        ) : undefined}>
        {heading ? <ConcertHeading concert={heading} /> : null}
        {mine ? null : asked.map((a) => <DeclinedAnswer key={a.groupId} groupId={a.groupId} />)}
        <MotionList ids={listed}>{body}</MotionList>
      </Screen>
      {asking ? <JoinSheet key={asking.id} group={asking} onClose={() => setAsking(null)} /> : null}
      {/* Only over this screen: one that is covered by another must not open a dialog on top of it. */}
      {focused && !asking ? asked.map((a) => <AcceptedAnswer key={a.groupId} groupId={a.groupId} />) : null}
    </>
  );
}

function Suggestions({ list, openRequests, concertId, onAsk }: {
  list: MatchSuggestion[]; openRequests: GroupView[]; concertId: string; onAsk: (group: GroupView) => void;
}) {
  const { t } = useTranslation('matches');
  const close = list.filter((s) => s.isClose);
  const others = list.filter((s) => !s.isClose);
  // A group that filled up is no longer suggested, but the request still needs a way to cancel it.
  const waiting = openRequests.filter((g) => !list.some((s) => s.group.id === g.id));
  const changePlan = {
    label: t('changePlan'),
    onPress: () => router.navigate({ pathname: '/concert/[id]/plan' as const, params: { id: concertId } }),
  };
  return (
    <>
      {waiting.length ? (
        <GroupSection title={t('ask.askedTitle')} items={waiting.map((group) => ({ group }))} before={0} onAsk={onAsk} />
      ) : null}
      {close.length ? (
        <>
          <View style={{ paddingHorizontal: space.screen, paddingTop: space.lg }}>
            <Text color="textMuted">{t('order')}</Text>
          </View>
          <Rows items={close} before={waiting.length} onAsk={onAsk} />
        </>
      ) : (
        <StateMessage
          title={t(others.length ? 'noClose.title' : 'empty.title')}
          body={t(others.length ? 'noClose.body' : 'empty.body')}
          action={changePlan}
        />
      )}
      {others.length ? (
        <GroupSection
          title={t('notClose.title')}
          detail={t('notClose.detail')}
          items={others}
          before={waiting.length + close.length}
          onAsk={onAsk}
        />
      ) : null}
    </>
  );
}

type Item = { group: GroupView; reasons?: readonly MatchReason[] };

type RowsProps = {
  items: readonly Item[];
  /** How many rows stand above these on the screen, so all of them appear from top to bottom. */
  before: number;
  onAsk: (group: GroupView) => void;
};

function GroupSection({ title, detail, ...rows }: RowsProps & { title: string; detail?: string }) {
  return (
    <>
      <Section title={title} detail={detail} padded>{null}</Section>
      <Rows {...rows} />
    </>
  );
}

function Rows({ items, before, onAsk }: RowsProps) {
  return items.map(({ group, reasons }, index) => (
    <ListItemMotion key={group.id} id={group.id}>
      <Appear index={before + index}>
        {index > 0 ? <Divider /> : null}
        <GroupRow group={group} reasons={reasons} onAsk={onAsk} />
      </Appear>
    </ListItemMotion>
  ));
}
