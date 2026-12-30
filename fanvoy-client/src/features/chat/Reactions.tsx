import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import type { MessageView } from '@/domain/models';
import { radius, space, touch, useColors } from '@/theme';

import { BottomSheet } from './BottomSheet';

type Reaction = MessageView['reactions'][number];

/** One entry for each emoji, in the order they were first used. */
function grouped(reactions: readonly Reaction[]) {
  const groups = new Map<string, { emoji: string; count: number; mine: boolean }>();
  for (const { emoji, isMine } of reactions) {
    const before = groups.get(emoji);
    groups.set(emoji, { emoji, count: (before?.count ?? 0) + 1, mine: isMine || !!before?.mine });
  }
  return [...groups.values()];
}

const spoken = (t: TFunction<'chat'>, reactions: readonly Reaction[]) => t('reactions.label', {
  list: reactions
    .map((r) => t('reactions.one', { name: r.isMine ? t('reactions.youInList') : r.displayName, emoji: r.emoji }))
    .join(', '),
});

/** Small pills under a message. All of them together are one button that shows who reacted. */
export function Reactions({ messageId, reactions, onOpen }: {
  messageId: string; reactions: readonly Reaction[]; onOpen: (messageId: string) => void;
}) {
  const { t } = useTranslation('chat');
  const colors = useColors();
  return (
    <Pressable
      testID={`reactions-${messageId}`}
      accessibilityRole="button"
      accessibilityLabel={spoken(t, reactions)}
      accessibilityHint={t('reactions.hint')}
      onPress={() => onOpen(messageId)}
      style={({ pressed }) => [styles.strip, pressed && { opacity: 0.6 }]}>
      {grouped(reactions).map(({ emoji, count, mine }) => (
        <View
          key={emoji}
          style={[styles.pill, { backgroundColor: colors.surface, borderColor: mine ? colors.text : colors.divider }]}>
          <Text variant="small">{count > 1 ? `${emoji} ${count}` : emoji}</Text>
        </View>
      ))}
    </Pressable>
  );
}

/** Who reacted with what. Mount it to open it. */
export function ReactionsSheet({ reactions, onClose }: { reactions: readonly Reaction[]; onClose: () => void }) {
  const { t } = useTranslation(['chat', 'common']);
  return (
    <BottomSheet title={t('reactions.title')} closeLabel={t('common:actions.done')} onClose={onClose}>
      {reactions.map((r) => {
        const name = r.isMine ? t('message.you') : r.displayName;
        return (
          <View key={r.userId} accessible accessibilityLabel={t('reactions.one', { name, emoji: r.emoji })} style={styles.person}>
            <Text style={{ flex: 1 }}>{name}</Text>
            <Text style={styles.emoji}>{r.emoji}</Text>
          </View>
        );
      })}
    </BottomSheet>
  );
}

/** The pills are low, so the button around them reaches a little over the bubble above and the space below. */
const REACH = 10;

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, maxWidth: '100%', minWidth: touch, minHeight: touch,
    paddingVertical: REACH, marginVertical: -REACH,
  },
  pill: { borderWidth: 1, borderRadius: radius.tag, paddingHorizontal: space.sm, paddingVertical: 3 },
  person: {
    minHeight: touch + 8, flexDirection: 'row', alignItems: 'center', gap: space.lg,
    paddingHorizontal: space.screen, paddingVertical: space.md,
  },
  emoji: { fontSize: 22, lineHeight: 30 },
});
