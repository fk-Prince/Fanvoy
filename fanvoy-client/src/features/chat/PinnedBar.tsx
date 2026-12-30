import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import type { MessageView } from '@/domain/models';
import { space, touch, useColors } from '@/theme';

import { messageText } from './messageText';

/** Under the meeting point: how many are pinned, and the message pinned last on a line of its own. Opens all of them. */
export function PinnedBar({ groupId, pins }: { groupId: string; pins: readonly MessageView[] }) {
  const { t } = useTranslation('chat');
  const colors = useColors();
  const newest = pins[0];
  if (!newest) return null;
  const text = messageText(t, newest);
  const words = newest.isMine ? t('list.lastMine', { text }) : t('list.lastTheirs', { name: newest.sender.displayName, text });
  const count = t('pins.count', { count: pins.length });
  return (
    <Pressable
      testID="pinned-bar"
      accessibilityRole="button"
      accessibilityLabel={`${count}. ${words}`}
      accessibilityHint={t('pins.barHint')}
      onPress={() => router.navigate({ pathname: '/group/[id]/pinned', params: { id: groupId } })}
      android_ripple={{ color: colors.divider }}
      style={({ pressed }) => [styles.bar, { borderBottomColor: colors.divider }, pressed && { backgroundColor: colors.surface }]}>
      <View style={styles.icon}><Icon name="pushpin" size={20} color="textMuted" /></View>
      <View style={styles.words}>
        <Text variant="label" color="textMuted">{count}</Text>
        <Text variant="small" numberOfLines={1}>{words}</Text>
      </View>
      <Icon name="forward" size={20} color="textMuted" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: touch + 8, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.screen,
    paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // As wide as the mark of the meeting point, so that the words of both bars start at the same edge.
  icon: { width: 32, alignItems: 'center' },
  words: { flex: 1, gap: space.xs / 2 },
});
