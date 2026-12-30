import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Divider, Icon, Text, type IconName } from '@/components/ui';
import { REACTIONS, type MessageView, type Reaction } from '@/domain/models';
import { radius, space, touch, useColors } from '@/theme';

import { BottomSheet } from './BottomSheet';
import { messageText } from './messageText';

/**
 * What can be done with one message. Leave out `onReact` or `onPin` where that is not possible, as in a read-only chat.
 * Someone else's message can always be reported and its sender blocked.
 */
export function MessageSheet({ message, onReact, onPin, onReport, onBlock, onClose }: {
  message: MessageView;
  onReact?: (messageId: string, emoji: Reaction | null) => void;
  onPin?: (messageId: string, pinned: boolean) => void;
  onReport: (messageId: string, sender: MessageView['sender']) => void;
  onBlock: (sender: MessageView['sender']) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['chat', 'common']);
  const { id, sender, isMine } = message;
  const pinned = message.pinnedAt !== null;
  const mine = message.reactions.find((r) => r.isMine)?.emoji;
  // Closed first: a choice can open a question or another screen, which must not end up behind the sheet.
  const choose = (action: () => void) => () => { onClose(); action(); };

  return (
    <BottomSheet
      title={isMine ? t('sheet.mine') : t('message.menuTitle', { name: sender.displayName })}
      detail={messageText(t, message)}
      closeLabel={t('common:actions.cancel')}
      onClose={onClose}>
      {onReact ? (
        <View style={styles.reactions}>
          {REACTIONS.map((emoji) => (
            <ReactionButton
              key={emoji}
              emoji={emoji}
              selected={emoji === mine}
              onPress={choose(() => onReact(id, emoji === mine ? null : emoji))}
            />
          ))}
        </View>
      ) : null}
      {onReact && onPin ? <Divider /> : null}
      {onPin ? (
        <SheetAction
          icon={pinned ? 'unpin' : 'pushpin'}
          label={pinned ? t('pins.unpin') : t('pins.pin')}
          onPress={choose(() => onPin(id, !pinned))}
        />
      ) : null}
      {isMine ? null : (
        <>
          <SheetAction icon="flag" label={t('message.report')} onPress={choose(() => onReport(id, sender))} />
          <SheetAction
            icon="block"
            destructive
            label={t('message.block', { name: sender.displayName })}
            onPress={choose(() => onBlock(sender))}
          />
        </>
      )}
    </BottomSheet>
  );
}

function ReactionButton({ emoji, selected, onPress }: { emoji: Reaction; selected: boolean; onPress: () => void }) {
  const { t } = useTranslation('chat');
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('sheet.react', { emoji })}
      accessibilityHint={selected ? t('sheet.takeBack') : undefined}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.reaction,
        // An outline as well as a tone, so the choice does not depend on color alone.
        selected && { backgroundColor: colors.soft, borderColor: colors.text },
        pressed && { backgroundColor: colors.divider },
      ]}>
      {/* The button is a fixed 48, so the emoji may only grow a little with the text size. */}
      <Text maxFontSizeMultiplier={1.2} style={styles.emoji}>{emoji}</Text>
    </Pressable>
  );
}

function SheetAction({ icon, label, destructive = false, onPress }: {
  icon: IconName; label: string; destructive?: boolean; onPress: () => void;
}) {
  const colors = useColors();
  const ink = destructive ? 'error' : 'text';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      android_ripple={{ color: colors.divider }}
      style={({ pressed }) => [styles.action, pressed && { backgroundColor: colors.divider }]}>
      <Icon name={icon} color={ink} />
      <Text color={ink} style={{ flex: 1 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Six buttons of 48 fit next to each other on a 320 wide phone only with this narrower edge.
  reactions: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: space.md, paddingBottom: space.lg,
  },
  reaction: {
    width: touch, height: touch, borderRadius: radius.tag, borderWidth: 2, borderColor: 'transparent',
    alignItems: 'center', justifyContent: 'center',
  },
  emoji: { fontSize: 26, lineHeight: 34 },
  action: {
    minHeight: touch + 8, flexDirection: 'row', alignItems: 'center', gap: space.lg,
    paddingHorizontal: space.screen, paddingVertical: space.lg,
  },
});
