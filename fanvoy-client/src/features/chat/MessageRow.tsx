import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';

import { Avatar, Icon, Text } from '@/components/ui';
import type { MessageView } from '@/domain/models';
import { zoneTime } from '@/domain/time';
import { useLocale } from '@/i18n';
import { radius, space, touch, useColors } from '@/theme';

import { MediaBubble } from './MediaBubble';
import { messageText } from './messageText';
import { Reactions } from './Reactions';
import type { ChatEntry, ChatRow } from './rows';
import { deviceZone } from './time';

type Row = Extract<ChatRow, { type: 'message' }>;
type Sender = MessageView['sender'];
const AVATAR = 32;

export type MessageHandlers = {
  /** Everything that can be done with a stored message. */
  onMenu: (messageId: string) => void;
  onPin: (messageId: string, pinned: boolean) => void;
  onReport: (messageId: string, sender: Sender) => void;
  onBlock: (sender: Sender) => void;
  onOpenMedia: (entry: ChatEntry) => void;
  onOpenReactions: (messageId: string) => void;
  onRetry: (clientId: string) => void;
  onRemove: (clientId: string) => void;
};

/** Compared by its props: give it handlers that stay the same, so that opening a sheet draws no message again. */
export const MessageRow = memo(function MessageRow({ row, canRetry, canChange, ...on }: {
  row: Row; canRetry: boolean;
  /** Whether the viewer may react and pin. */
  canChange: boolean;
} & MessageHandlers) {
  const { t } = useTranslation(['chat', 'common']);
  const locale = useLocale();
  const colors = useColors();
  const { entry, first, last } = row;
  const { key, media, isMine } = entry;
  const time = zoneTime(entry.at, deviceZone(), locale);
  const words = messageText(t, entry);
  const pinned = entry.pinnedAt !== null;
  const stored = entry.status === 'sent';
  const failed = entry.status === 'failed';
  const status = stored ? null : failed ? t('message.notSent') : t('message.sending');
  const reason = !failed || !entry.code || entry.code === 'network' ? null
    // The usual text is about joining a group.
    : entry.code === 'concert_closed' ? t('message.cancelled') : t(`common:errors.${entry.code}`);

  const shownTime = isMine && row.latestMine ? t('message.sent', { time }) : last ? time : null;
  const meta = !stored ? null
    : !pinned ? shownTime
      : shownTime ? t('message.pinnedAt', { time: shownTime }) : t('message.pinned');

  // In a chat that is only for reading, nothing can be done with one's own messages.
  const hasMenu = stored && (canChange || !isMine);
  const openMenu = hasMenu ? () => on.onMenu(key) : undefined;
  const openMedia = () => on.onOpenMedia(entry);

  const actions = [
    ...(stored && canChange ? [
      { name: 'react', label: t('message.react') },
      { name: 'pin', label: pinned ? t('pins.unpin') : t('pins.pin') },
    ] : []),
    ...(isMine ? [] : [
      { name: 'report', label: t('message.report') },
      { name: 'block', label: t('message.block', { name: entry.sender.displayName }) },
    ]),
  ];
  const act = ({ nativeEvent: { actionName } }: AccessibilityActionEvent) => {
    if (actionName === 'react') on.onMenu(key);
    if (actionName === 'pin') on.onPin(key, !pinned);
    if (isMine) return;
    if (actionName === 'report') on.onReport(key, entry.sender);
    if (actionName === 'block') on.onBlock(entry.sender);
  };

  const side = isMine ? styles.end : styles.start;
  const bubble = isMine
    ? { backgroundColor: colors.soft, borderColor: failed ? colors.error : colors.soft }
    : { backgroundColor: colors.surface, borderColor: colors.divider };

  const content = (
    <View style={styles.column}>
      <Pressable
        testID={`message-${key}`}
        accessible
        accessibilityLabel={[
          isMine ? t('message.mineLabel', { time, text: words }) : t('message.theirsLabel', { name: entry.sender.displayName, time, text: words }),
          status, reason, pinned ? t('message.pinned') : null,
        ].filter(Boolean).join('. ')}
        accessibilityHint={media ? t('media.openHint') : undefined}
        accessibilityActions={actions}
        onAccessibilityAction={act}
        // Only a screen reader comes here with a photo or video: a finger reaches the picture itself.
        onPress={media ? openMedia : undefined}
        onLongPress={openMenu}
        style={({ pressed }) => [styles.words, pressed && hasMenu && { opacity: 0.7 }]}>
        {!isMine && first ? <Text variant="small" style={styles.name}>{entry.sender.displayName}</Text> : null}
        {media ? <View style={[styles.media, side]}><MediaBubble media={media} onOpen={openMedia} onLongPress={openMenu} /></View> : null}
        {entry.text ? <View style={[styles.bubble, side, bubble]}><Text>{entry.text}</Text></View> : null}
        {status ? (
          <View style={[styles.status, side]} accessibilityLiveRegion={failed ? 'polite' : 'none'}>
            {failed ? <Icon name="error" size={16} color="error" /> : null}
            <Text variant="label" color={failed ? 'error' : 'textMuted'} style={{ flexShrink: 1 }}>{status}</Text>
          </View>
        ) : null}
        {reason ? <Text variant="small" color="textMuted" style={side}>{reason}</Text> : null}
      </Pressable>
      {/* Not inside the message, where a screen reader could not reach it. */}
      {entry.reactions.length ? (
        <View style={side}><Reactions messageId={key} reactions={entry.reactions} onOpen={on.onOpenReactions} /></View>
      ) : null}
      {meta ? (
        <View style={[styles.status, side]}>
          {pinned ? <Icon name="pushpin" size={14} color="textMuted" /> : null}
          {/* The label of the message already says this. */}
          <Text variant="label" color="textMuted" accessible={false} importantForAccessibility="no" style={styles.meta}>{meta}</Text>
        </View>
      ) : null}
    </View>
  );

  // What hangs under a bubble must not look like a part of the next one.
  const hangsBelow = !last && (entry.reactions.length > 0 || meta !== null);
  const gap = { marginTop: first ? space.md : space.xs, marginBottom: hangsBelow ? space.sm : 0 };
  if (!isMine) {
    const { displayName, photoUri } = entry.sender;
    return (
      <View style={[styles.theirs, gap]}>
        <View style={styles.avatar}>{last ? <Avatar name={displayName} photoUri={photoUri} size={AVATAR} /> : null}</View>
        {content}
      </View>
    );
  }
  return (
    <View style={[styles.mine, gap]}>
      {content}
      {failed ? (
        <View style={styles.actions}>
          {canRetry ? (
            <TextAction label={t('common:actions.retry')} spoken={t('message.retryLabel', { text: words })} onPress={() => on.onRetry(key)} />
          ) : null}
          <TextAction label={t('common:actions.remove')} spoken={t('message.removeLabel', { text: words })} onPress={() => on.onRemove(key)} />
        </View>
      ) : null}
    </View>
  );
});

/** Small action under a message. Its spoken name says which message it belongs to. */
function TextAction({ label, spoken, onPress }: { label: string; spoken: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && { opacity: 0.6 }]}>
      <Text variant="small" style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  theirs: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingEnd: space.xl },
  mine: { alignItems: 'flex-end', paddingStart: space.xxxl },
  avatar: { width: AVATAR },
  column: { flexShrink: 1, maxWidth: '100%', gap: space.xs },
  words: { gap: space.xs },
  start: { alignSelf: 'flex-start' },
  end: { alignSelf: 'flex-end' },
  name: { fontWeight: '600', marginStart: space.xs },
  meta: { flexShrink: 1 },
  media: { maxWidth: '100%' },
  bubble: { maxWidth: '100%', borderWidth: 1, borderRadius: radius.card, paddingHorizontal: space.md, paddingVertical: space.sm },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%', paddingHorizontal: space.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.sm },
  action: { minHeight: touch, minWidth: touch, paddingHorizontal: space.sm, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontWeight: '600', textDecorationLine: 'underline' },
});
