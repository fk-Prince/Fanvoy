import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, IconButton, Text } from '@/components/ui';
import type { GroupView } from '@/domain/models';
import { sameClock, venueDate, zoneTime } from '@/domain/time';
import { useLocale } from '@/i18n';
import { openInMaps } from '@/lib/maps';
import { space, touch, useColors, useIsDark } from '@/theme';

import { deviceZone } from './time';

/** The supplied symbol, unchanged. Plum or white here, because the send button is the one pink element. */
function PickMark() {
  const dark = useIsDark();
  return (
    <Image
      source={dark
        ? require('../../../fanvoy-logo/symbol/fanvoy-symbol-white.svg')
        : require('../../../fanvoy-logo/symbol/fanvoy-symbol-dark.svg')}
      style={styles.mark}
      contentFit="contain"
      accessible={false}
    />
  );
}

/** Pinned above the messages. Opens the edit screen, or invites the group to set a place. */
export function MeetingPointBar({ group, editable }: { group: GroupView; editable: boolean }) {
  const { t } = useTranslation(['chat', 'common']);
  const locale = useLocale();
  const colors = useColors();
  const point = group.meetingPoint;
  const { timeZone, city } = group.concert.venue;
  const open = () => router.navigate({ pathname: '/group/[id]/meeting-point', params: { id: group.id } });

  if (!point) {
    if (!editable || !group.concert.joinable.ok) return null;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('meeting.prompt')}
        accessibilityHint={t('meeting.promptDetail')}
        onPress={open}
        android_ripple={{ color: colors.divider }}
        style={({ pressed }) => [styles.bar, styles.line, { borderBottomColor: colors.divider }, pressed && { backgroundColor: colors.surface }]}>
        <View style={styles.icon}><Icon name="add" size={22} color="textMuted" /></View>
        <View style={styles.words}>
          <Text>{t('meeting.prompt')}</Text>
          <Text variant="small" color="textMuted">{t('meeting.promptDetail')}</Text>
        </View>
      </Pressable>
    );
  }

  const zone = deviceZone();
  const when = t('meeting.when', { date: venueDate(point.at, timeZone, locale), time: zoneTime(point.at, timeZone, locale), city });
  const yourTime = sameClock(point.at, timeZone, zone)
    ? null
    : t('meeting.yourTime', { date: venueDate(point.at, zone, locale), time: zoneTime(point.at, zone, locale) });

  const { pin } = point;
  return (
    <View style={[styles.pinned, { backgroundColor: colors.surface, borderBottomColor: colors.divider }]}>
      <Pressable
        accessible
        accessibilityRole={editable ? 'button' : 'text'}
        accessibilityLabel={[t('meeting.pinLabel', { place: point.place }), when, yourTime, point.note].filter(Boolean).join('. ')}
        accessibilityHint={editable ? t('meeting.pinHint') : undefined}
        disabled={!editable}
        onPress={open}
        android_ripple={{ color: colors.divider }}
        style={({ pressed }) => [styles.bar, styles.fill, pressed && { opacity: 0.7 }]}>
        <PickMark />
        <View style={styles.words}>
          <Text variant="strong" numberOfLines={2}>{point.place}</Text>
          <Text variant="small">{when}</Text>
          {yourTime ? <Text variant="small" color="textMuted">{yourTime}</Text> : null}
          {point.note ? <Text variant="small" color="textMuted" numberOfLines={2}>{point.note}</Text> : null}
        </View>
        {editable ? <Icon name="edit" size={20} color="textMuted" /> : null}
      </Pressable>
      {pin ? <IconButton icon="external" label={t('common:map.open')} onPress={() => openInMaps(pin)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: touch + 8, flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.screen, paddingVertical: space.md,
  },
  line: { borderBottomWidth: StyleSheet.hairlineWidth },
  pinned: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  fill: { flex: 1 },
  words: { flex: 1, gap: space.xs },
  mark: { width: 32, height: 32 },
  icon: { width: 32, alignItems: 'center' },
});
