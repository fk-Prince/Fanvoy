import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, DateField, Notice, QueryView, Screen, StateMessage, Text, TextField, TimeField } from '@/components/ui';
import type { FoundPlace, GroupView, Pin } from '@/domain/models';
import { dateInZone, venueDate, zonedToUtc, zoneTime } from '@/domain/time';
import { PinField } from '@/features/map/PinField';
import { useClearMeetingPoint, useGroup, useSetMeetingPoint } from '@/hooks/queries';
import { useErrorText } from '@/hooks/useErrorText';
import { useLocale } from '@/i18n';
import { confirm } from '@/lib/dialogs';
import { space } from '@/theme';

import { groupAccess, NoAccess } from './NoAccess';
import { clockInZone } from './time';

const TWO_HOURS_MS = 2 * 60 * 60_000;

const leave = (groupId: string) => {
  if (router.canGoBack()) router.back();
  else router.replace({ pathname: '/group/[id]/chat', params: { id: groupId } });
};

export function MeetingPointScreen({ groupId }: { groupId: string }) {
  const { t } = useTranslation('chat');
  const group = useGroup(groupId);
  const access = groupAccess(group);
  if (access !== 'ok') return <NoAccess access={access} groupId={groupId} />;
  if (!group.data) return <Screen padded={false}><QueryView query={group}>{() => null}</QueryView></Screen>;
  if (group.data.concert.status === 'cancelled') {
    return (
      <Screen padded={false}>
        <StateMessage
          title={t('meeting.cancelledTitle')}
          body={t('meeting.cancelledBody')}
          action={{ label: t('meeting.backToChat'), onPress: () => leave(groupId) }}
        />
      </Screen>
    );
  }
  return <MeetingPointForm group={group.data} />;
}

/** Two hours before the show, or the start itself when that is already past. */
const suggestedTime = (startsAt: string) => {
  const early = Date.parse(startsAt) - TWO_HOURS_MS;
  return early > Date.now() ? new Date(early).toISOString() : startsAt;
};

function MeetingPointForm({ group }: { group: GroupView }) {
  const { t } = useTranslation(['chat', 'common']);
  const errorText = useErrorText();
  const locale = useLocale();
  const { concert, meetingPoint: point } = group;
  const { timeZone, city } = concert.venue;
  const initialAt = point?.at ?? suggestedTime(concert.startsAt);

  const [place, setPlace] = useState(point?.place ?? '');
  const [date, setDate] = useState(() => dateInZone(initialAt, timeZone));
  const [time, setTime] = useState(() => clockInZone(initialAt, timeZone));
  const [note, setNote] = useState(point?.note ?? '');
  const [pin, setPin] = useState(point?.pin ?? null);
  const [today] = useState(() => dateInZone(Date.now(), timeZone));
  const [errors, setErrors] = useState<{ place?: string; time?: string }>({});

  const save = useSetMeetingPoint(group.id);
  const clear = useClearMeetingPoint(group.id);
  const busy = save.isPending || clear.isPending;
  const problem = save.error ?? clear.error;

  const submit = () => {
    const at = zonedToUtc(date, time, timeZone);
    // Someone fixing only the place or note of a point whose time just passed can still save it.
    const timeChanged = !point || Date.parse(at) !== Date.parse(point.at);
    const found = {
      place: place.trim() ? undefined : t('meeting.placeRequired'),
      time: timeChanged && Date.parse(at) <= Date.now() ? t('meeting.timePassed', { city }) : undefined,
    };
    setErrors(found);
    if (found.place || found.time) return;
    clear.reset();
    save.mutate({ place: place.trim(), at, note: note.trim(), pin }, { onSuccess: () => leave(group.id) });
  };

  const movePin = (spot: Pin, there: FoundPlace | null) => {
    setPin(spot);
    // Only a start: what is already written is often more exact than the map.
    if (!there || place.trim()) return;
    setPlace(there.name.slice(0, 120));
    setErrors((e) => ({ ...e, place: undefined }));
  };

  const askToRemove = async () => {
    const agreed = await confirm({
      title: t('meeting.removeTitle'), message: t('meeting.removeBody'), confirmLabel: t('common:actions.remove'), destructive: true,
    });
    if (!agreed) return;
    save.reset();
    clear.mutate(undefined, { onSuccess: () => leave(group.id) });
  };

  const lastDay = dateInZone(concert.endsAt, timeZone);

  return (
    <Screen
      footer={(
        <>
          {problem ? <Notice tone="error" body={errorText(problem)} /> : null}
          <Button testID="save-meeting-point" label={t('meeting.save')} loading={save.isPending} disabled={busy} onPress={submit} />
        </>
      )}>
      <View style={{ gap: space.xxl }}>
        <View style={{ gap: space.sm }}>
          <Text variant="heading">{concert.name}</Text>
          <Text color="textMuted">
            {t('meeting.showStarts', {
              date: venueDate(concert.startsAt, timeZone, locale), time: zoneTime(concert.startsAt, timeZone, locale), city,
            })}
          </Text>
        </View>
        <TextField
          label={t('meeting.place')}
          hint={t('meeting.placeHint')}
          placeholder={t('meeting.placePlaceholder')}
          maxLength={120}
          value={place}
          error={errors.place}
          onChangeText={(value) => { setPlace(value); setErrors((e) => ({ ...e, place: undefined })); }}
        />
        <PinField
          label={t('meeting.pin')}
          hint={t('meeting.pinHelp')}
          title={t('meeting.pickTitle')}
          placeholder={t('meeting.searchPlaceholder')}
          preview={t('common:map.preview')}
          near={concert.venue}
          pin={pin}
          onChange={movePin}
          onRemove={() => setPin(null)}
        />
        <DateField
          label={t('meeting.date')}
          value={date}
          min={date < today ? date : today}
          max={lastDay > today ? lastDay : today}
          onChange={(value) => { setDate(value); setErrors((e) => ({ ...e, time: undefined })); }}
        />
        <TimeField
          label={t('meeting.time')}
          hint={t('meeting.timeHint', { city })}
          value={time}
          error={errors.time}
          onChange={(value) => { setTime(value); setErrors((e) => ({ ...e, time: undefined })); }}
        />
        <TextField
          label={t('meeting.note')}
          hint={t('meeting.noteHint')}
          maxLength={200}
          multiline
          value={note}
          onChangeText={setNote}
        />
        <Text variant="small" color="textMuted">{t('meeting.membersOnly')}</Text>
        {point ? (
          <Button kind="destructive" label={t('meeting.remove')} loading={clear.isPending} disabled={busy} onPress={() => void askToRemove()} />
        ) : null}
      </View>
    </Screen>
  );
}
