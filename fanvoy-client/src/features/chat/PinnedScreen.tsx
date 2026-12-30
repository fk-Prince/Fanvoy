import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';

import { Button, Divider, Loading, Notice, QueryView, Screen, StateMessage, Text } from '@/components/ui';
import type { GroupView, MessageView } from '@/domain/models';
import { useGroup, usePinned } from '@/hooks/queries';
import { useLocale } from '@/i18n';
import { space } from '@/theme';

import { MediaBubble } from './MediaBubble';
import { MediaViewer } from './MediaViewer';
import { reportMessage, useBlockSender } from './messageSafety';
import { MessageSheet } from './MessageSheet';
import { messageText } from './messageText';
import { groupAccess, NoAccess } from './NoAccess';
import { listTime } from './time';
import { useChatErrorText } from './useChatErrorText';
import { useMessageChanges } from './useMessageChanges';
import { useToday } from './useToday';

/** Every pinned message of a group, also those too old for the chat to show. */
export function PinnedScreen({ groupId }: { groupId: string }) {
  const group = useGroup(groupId);
  const pins = usePinned(groupId);
  // Kept here because the list below goes away while a block is on its way, and a failure must still be shown.
  const blocking = useBlockSender();
  const access = groupAccess(group, pins.error);
  if (blocking.leaving) return <Screen><Loading /></Screen>;
  if (access !== 'ok') return <NoAccess access={access} groupId={groupId} />;
  if (!group.data) return <Screen padded={false}><QueryView query={group}>{() => null}</QueryView></Screen>;
  return <PinnedList group={group.data} pins={pins} blocking={blocking} />;
}

function PinnedList({ group, pins, blocking }: {
  group: GroupView; pins: ReturnType<typeof usePinned>; blocking: ReturnType<typeof useBlockSender>;
}) {
  const { t } = useTranslation('chat');
  const errorText = useChatErrorText();
  const today = useToday();
  const changes = useMessageChanges(group.id);
  const [open, setOpen] = useState<{ kind: 'menu' | 'media'; id: string } | null>(null);
  // Closes when the message is not here anymore, such as when its sender blocked the viewer.
  const chosen = open ? pins.data?.find((m) => m.id === open.id) : undefined;
  if (open && !chosen) setOpen(null);
  const canUnpin = group.concert.status !== 'cancelled' && group.status !== 'closed';
  const problem = blocking.error ?? changes.error ?? (pins.data ? pins.error : null);
  const askToBlock = (sender: MessageView['sender']) => void blocking.ask(group, sender);
  const close = () => setOpen(null);

  return (
    <Screen padded={false}>
      {problem ? <View style={styles.notice}><Notice tone="error" body={errorText(problem)} /></View> : null}
      <QueryView
        query={pins}
        isEmpty={(list) => list.length === 0}
        empty={<StateMessage title={t('pins.emptyTitle')} body={canUnpin ? t('pins.emptyBody') : t('pins.emptyReadOnly')} />}>
        {(list) => list.map((message, index) => (
          <View key={message.id}>
            {index > 0 ? <Divider /> : null}
            <PinnedMessage
              message={message}
              today={today}
              unpinning={changes.pinningId === message.id}
              onUnpin={canUnpin ? () => changes.pin(message.id, false) : undefined}
              onMenu={canUnpin || !message.isMine ? () => setOpen({ kind: 'menu', id: message.id }) : undefined}
              onOpenMedia={() => setOpen({ kind: 'media', id: message.id })}
              onBlock={askToBlock}
            />
          </View>
        ))}
      </QueryView>
      {open?.kind === 'menu' && chosen ? (
        <MessageSheet
          message={chosen}
          onPin={canUnpin ? changes.pin : undefined}
          onReport={reportMessage}
          onBlock={askToBlock}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'media' && chosen?.media ? (
        <MediaViewer media={chosen.media} title={senderName(chosen, t('message.you'))} onClose={close} />
      ) : null}
    </Screen>
  );
}

const senderName = ({ isMine, sender }: MessageView, you: string) => (isMine ? you : sender.displayName);

function PinnedMessage({ message, today, unpinning, onUnpin, onMenu, onOpenMedia, onBlock }: {
  message: MessageView; today: string; unpinning: boolean;
  onUnpin?: () => void; onMenu?: () => void; onOpenMedia: () => void; onBlock: (sender: MessageView['sender']) => void;
}) {
  const { t } = useTranslation('chat');
  const locale = useLocale();
  const { id, sender, isMine, media } = message;
  const time = listTime(message.sentAt, today, locale);
  const text = messageText(t, message);
  const act = ({ nativeEvent: { actionName } }: AccessibilityActionEvent) => {
    if (actionName === 'report') reportMessage(id, sender);
    if (actionName === 'block') onBlock(sender);
  };
  return (
    <View style={styles.item}>
      <Pressable
        testID={`pinned-${id}`}
        accessible
        accessibilityLabel={isMine ? t('message.mineLabel', { time, text }) : t('message.theirsLabel', { name: sender.displayName, time, text })}
        accessibilityHint={media ? t('media.openHint') : undefined}
        accessibilityActions={isMine ? [] : [
          { name: 'report', label: t('message.report') },
          { name: 'block', label: t('message.block', { name: sender.displayName }) },
        ]}
        onAccessibilityAction={act}
        onPress={media ? onOpenMedia : undefined}
        onLongPress={onMenu}
        style={({ pressed }) => [styles.words, pressed && !!onMenu && { opacity: 0.7 }]}>
        <View style={styles.head}>
          <Text variant="strong" style={{ flexShrink: 1 }}>{senderName(message, t('message.you'))}</Text>
          <Text variant="small" color="textMuted">{time}</Text>
        </View>
        {media ? <View style={styles.media}><MediaBubble media={media} onOpen={onOpenMedia} onLongPress={onMenu} /></View> : null}
        {message.text ? <Text>{message.text}</Text> : null}
      </Pressable>
      {onUnpin ? (
        <Button
          inline
          kind="secondary"
          icon="unpin"
          label={t('pins.unpin')}
          accessibilityLabel={t('pins.unpinLabel', { text })}
          loading={unpinning}
          onPress={onUnpin}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { paddingHorizontal: space.screen, paddingBottom: space.lg },
  item: { paddingHorizontal: space.screen, paddingVertical: space.xl, gap: space.lg },
  words: { gap: space.sm },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.md, rowGap: space.xs },
  media: { alignSelf: 'flex-start', maxWidth: '100%' },
});
