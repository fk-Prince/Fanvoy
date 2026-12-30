import { router, useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { ListItemMotion, MotionList } from '@/components/motion';
import { Button, Divider, Notice, Row, Screen, Section, Tag, Text, TextField } from '@/components/ui';
import { APP } from '@/config/app';
import type { GroupView } from '@/domain/models';
import { venueDate } from '@/domain/time';
import { AcceptedMoment } from '@/features/matches/AcceptedMoment';
import { useAskedGroups } from '@/features/matches/askedGroups';
import { useCancelRequest, useMyPlan, useRequestToJoin, useSession } from '@/hooks/queries';
import { useLocale } from '@/i18n';
import { space } from '@/theme';

import { GroupMembers } from './GroupMembers';
import { GroupRequests } from './GroupRequests';
import { MeetingPointSection } from './MeetingPointSection';
import { useOpenGroupRoute } from './navigation';
import { ActionError, goBackOr } from './shared';

const NOTE_MAX = 200;
const SECTIONS = ['meeting', 'members', 'manage'];

export function GroupContent({ group, leaveError }: { group: GroupView; leaveError: unknown }) {
  const { t } = useTranslation(['groups', 'common']);
  const { concert, viewer } = group;
  const inGroup = viewer.kind === 'member' || viewer.kind === 'organizer';
  const waiting = viewer.kind === 'requested' || viewer.kind === 'waitlisted';
  const concertOn = concert.joinable.ok;
  const canAsk = viewer.kind === 'none' && concertOn && (group.status === 'forming' || group.status === 'open');

  const session = useSession();
  const hasProfile = session.data?.hasProfile ?? false;
  const plan = useMyPlan(concert.id, hasProfile);
  const checking = session.isPending || (hasProfile && plan.isPending);
  const missing = checking ? null : !hasProfile ? 'profile' : plan.data === null ? 'plan' : null;

  const [note, setNote] = useState('');
  const ask = useRequestToJoin();
  const cancel = useCancelRequest();

  const id = group.id;
  const concertId = concert.id;
  const concertParams = { id: concertId };
  const openChat = useOpenGroupRoute('group/[id]/chat', id);

  // Shared with the matches screen, so whichever one is in front shows the answer, and only once.
  const focused = useIsFocused();
  const awaited = useAskedGroups((s) => s.asked.some((a) => a.groupId === id));
  const remember = useAskedGroups((s) => s.remember);
  const forget = useAskedGroups((s) => s.forget);
  useEffect(() => {
    if (waiting) remember({ concertId, groupId: id });
    // A declined or cancelled request is already spelled out on this page.
    else if (focused && !inGroup) forget(id);
  }, [waiting, inGroup, focused, concertId, id, remember, forget]);

  const cancelRequest = () => cancel.mutate(id, {
    onSuccess: (left) => {
      if (left) return;
      // This group no longer exists for them, so there is no page to stay on.
      forget(id);
      goBackOr('/trips');
    },
  });

  function footer() {
    if (inGroup) {
      return <Button label={t('openChat')} icon="chat" onPress={openChat} />;
    }
    if (waiting) {
      return (
        <>
          <ActionError error={cancel.error} />
          <Button label={t('waiting.cancel')} kind="secondary" loading={cancel.isPending} onPress={cancelRequest} />
        </>
      );
    }
    if (canAsk && missing === 'profile') {
      return (
        <Button
          label={t('join.needProfile')}
          onPress={() => router.navigate({ pathname: '/profile-setup', params: { next: concert.id } })}
        />
      );
    }
    if (canAsk && missing === 'plan') {
      return <Button label={t('join.needPlan')} onPress={() => router.navigate({ pathname: '/concert/[id]/plan', params: concertParams })} />;
    }
    if (canAsk) {
      return (
        <>
          <ActionError error={ask.error} />
          <Button
            label={t('join.ask')}
            loading={ask.isPending || checking}
            onPress={() => ask.mutate({ groupId: id, note: note.trim() })}
          />
        </>
      );
    }
    if (!concertOn) return undefined;
    return (
      <Button
        label={t('join.findOthers')}
        // Matches are built from a plan; without one, the concert page is where to begin.
        onPress={() => router.navigate(plan.data
          ? { pathname: '/concert/[id]/matches', params: concertParams }
          : { pathname: '/concert/[id]', params: concertParams })}
      />
    );
  }

  return (
    <Screen padded={false} footer={footer()}>
      {awaited && inGroup && focused ? <AcceptedMoment group={group} onDone={() => forget(id)} /> : null}
      <View style={{ paddingHorizontal: space.screen, gap: space.md, marginBottom: space.lg }}>
        <Text variant="display">{group.name}</Text>
        <GroupStatus group={group} />
      </View>
      <ConcertRow group={group} />

      <View style={{ paddingHorizontal: space.screen, paddingTop: space.lg, gap: space.md }}>
        <ActionError error={leaveError} />
        <ConcertNotice group={group} inGroup={inGroup} />
        <View accessibilityLiveRegion="polite"><ViewerNotice group={group} /></View>
        {canAsk && missing === 'profile' ? <Text>{t('join.needProfileBody')}</Text> : null}
        {canAsk && missing === 'plan' ? <Text>{t('join.needPlanBody')}</Text> : null}
        {canAsk && !missing && !checking ? (
          <TextField
            label={t('join.note')}
            hint={t('join.noteHint', { max: NOTE_MAX })}
            value={note}
            onChangeText={setNote}
            maxLength={NOTE_MAX}
            editable={!ask.isPending}
            multiline
          />
        ) : null}
      </View>

      {/* One list, so an accepted person leaves the requests and enters the members while the sections between them slide. */}
      <MotionList ids={[...group.requests.map((r) => r.membershipId), ...group.members.map((m) => m.id), ...SECTIONS]}>
        {viewer.kind === 'organizer' ? <GroupRequests group={group} /> : null}
        <ListItemMotion id="meeting"><MeetingPointSection group={group} inGroup={inGroup} /></ListItemMotion>
        <ListItemMotion id="members"><GroupMembers group={group} /></ListItemMotion>

        {viewer.kind === 'organizer' ? (
          <ListItemMotion id="manage">
            <Section>
              <View style={{ paddingHorizontal: space.screen, marginBottom: space.xs }}>
                <Text variant="title">{t('manage.title')}</Text>
              </View>
              <Row icon="edit" title={t('manage.edit')} onPress={() => router.navigate({ pathname: '/group/[id]/edit', params: { id } })} />
              {APP.isDemo ? (
                <>
                  <Divider />
                  <View style={{ paddingHorizontal: space.screen, paddingTop: space.xl, gap: space.md }}>
                    <Tag label={t('demo.tag')} />
                    <Text variant="small" color="textMuted">{t('demo.body')}</Text>
                    <Button
                      label={t('demo.action')}
                      kind="secondary"
                      inline
                      onPress={() => router.navigate({ pathname: '/settings/demo', params: { groupId: id } })}
                    />
                  </View>
                </>
              ) : null}
            </Section>
          </ListItemMotion>
        ) : null}
      </MotionList>
    </Screen>
  );
}

function GroupStatus({ group }: { group: GroupView }) {
  const { t } = useTranslation('groups');
  const { status, openSpots: count, concert } = group;
  if (status !== 'closed' && !concert.joinable.ok && concert.joinable.reason === 'checking') {
    return <Text color="textMuted">{t('status.paused')}</Text>;
  }
  if (status === 'closed' || !concert.joinable.ok) return <Text color="textMuted">{t('status.closed')}</Text>;
  if (status === 'full') return <Text color="textMuted">{t('status.full')}</Text>;
  return <Text color="textMuted">{status === 'forming' ? t('status.forming', { count }) : t('status.open', { count })}</Text>;
}

function ConcertRow({ group: { concert } }: { group: GroupView }) {
  const { t } = useTranslation('groups');
  const locale = useLocale();
  const facts = [concert.venue.city, venueDate(concert.startsAt, concert.venue.timeZone, locale)];
  if (concert.unchecked) facts.push(t('concert.unchecked'));
  return (
    <>
      <Divider />
      <Row
        icon="calendar"
        title={concert.name}
        detail={facts}
        onPress={() => router.navigate({ pathname: '/concert/[id]', params: { id: concert.id } })}
      />
      <Divider />
    </>
  );
}

function ConcertNotice({ group: { concert }, inGroup }: { group: GroupView; inGroup: boolean }) {
  const { t } = useTranslation('groups');
  const locale = useLocale();
  if (concert.status === 'cancelled') {
    return <Notice tone="error" title={t('concert.cancelledTitle')} body={inGroup ? t('concert.cancelledMember') : t('concert.cancelledOther')} />;
  }
  if (!concert.joinable.ok && concert.joinable.reason === 'checking') {
    return <Notice tone="warning" title={t('concert.checkingTitle')} body={inGroup ? t('concert.checkingMember') : t('concert.checkingOther')} />;
  }
  if (!concert.joinable.ok) return <Notice title={t('concert.pastTitle')} body={t('concert.pastBody')} />;
  if (concert.status !== 'postponed') return null;
  const date = venueDate(concert.startsAt, concert.venue.timeZone, locale);
  if (!inGroup) return <Notice tone="warning" title={t('concert.postponedTitle')} body={t('concert.postponedOther', { date })} />;
  return (
    <Notice tone="warning" title={t('concert.postponedTitle')} body={t('concert.postponedMember', { date })}>
      <View style={{ marginTop: space.sm }}>
        <Button
          label={t('concert.checkPlan')}
          kind="secondary"
          inline
          onPress={() => router.navigate({ pathname: '/concert/[id]/plan', params: { id: concert.id } })}
        />
      </View>
    </Notice>
  );
}

/** Where someone outside the group stands with it. */
function ViewerNotice({ group: { concert, status, viewer } }: { group: GroupView }) {
  const { t } = useTranslation('groups');
  const concertOn = concert.joinable.ok;
  switch (viewer.kind) {
    case 'requested':
      return <Notice title={t('waiting.requestedTitle')} body={t('waiting.requestedBody')} />;
    case 'waitlisted':
      return <Notice title={t('waiting.waitlistedTitle')} body={t('waiting.waitlistedBody')} />;
    case 'declined':
      return <Notice title={t('declined.title')} body={concertOn ? t('declined.body') : t('declined.bodyClosed')} />;
    case 'removed':
      return <Notice title={t('removed.title')} body={concertOn ? t('removed.body') : t('removed.bodyClosed')} />;
    case 'none':
      if (!concertOn) return null;
      if (status === 'full') return <Text>{t('join.fullBody')}</Text>;
      if (status === 'closed') return <Text>{t('join.closedBody')}</Text>;
      return null;
    default:
      return null;
  }
}
