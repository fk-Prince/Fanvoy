import { Stack, useIsFocused } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ListItemMotion, MotionList } from '@/components/motion';
import { IconButton, Loading, Notice, QueryView, Screen, StateMessage, Text, useBottomSpace } from '@/components/ui';
import { APP } from '@/config/app';
import type { GroupView, MessageView } from '@/domain/models';
import { useOpenGroupRoute } from '@/features/groups/navigation';
import { useAskedGroups } from '@/features/matches/askedGroups';
import { useGroup, useMarkRead, useMessages, usePinned } from '@/hooks/queries';
import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { useLocale } from '@/i18n';
import { MESSAGES_SHOWN } from '@/services';
import { confirm } from '@/lib/dialogs';
import { space, useColors } from '@/theme';

import { Composer } from './Composer';
import { MeetingPointBar } from './MeetingPointBar';
import { MediaViewer } from './MediaViewer';
import { MessageRow } from './MessageRow';
import { reportMessage, useBlockSender } from './messageSafety';
import { MessageSheet } from './MessageSheet';
import { groupAccess, NoAccess } from './NoAccess';
import { dropStored, outboxKey, useUnsent } from './outbox';
import { PinnedBar } from './PinnedBar';
import { ReactionsSheet } from './Reactions';
import { buildRows, type ChatEntry, type ChatRow } from './rows';
import { dayKind, deviceZone, shortDate } from './time';
import { useChatErrorText } from './useChatErrorText';
import { useMessageChanges } from './useMessageChanges';
import { useOutgoing } from './useOutgoing';
import { useToday } from './useToday';

const SHORT_PHONE = 760;

export function ChatScreen({ groupId }: { groupId: string }) {
  const { t } = useTranslation('chat');
  const group = useGroup(groupId);
  const messages = useMessages(groupId);
  // Kept here because the room below goes away while a block is on its way, and a failure must still be shown.
  const blocking = useBlockSender();
  const access = groupAccess(group, messages.error);
  const isMember = access === 'ok' && !!group.data;

  const openGroup = useOpenGroupRoute('group/[id]/index', groupId);
  const refresh = () => { void group.refetch(); void messages.refetch(); };

  function body() {
    // Blocking someone ends the shared group a moment before this screen closes.
    if (blocking.leaving) return <Screen><Loading /></Screen>;
    if (access !== 'ok') return <NoAccess access={access} groupId={groupId} />;
    if (!group.data) return <Screen padded={false}><QueryView query={group}>{() => null}</QueryView></Screen>;
    return <ChatRoom group={group.data} messages={messages} blocking={blocking} onRefused={refresh} />;
  }

  return (
    <>
      <Stack.Screen options={{
        title: group.data?.name ?? t('chat.title'),
        headerRight: isMember && !blocking.leaving
          ? () => <IconButton icon="info" label={t('chat.openGroup')} onPress={openGroup} />
          : undefined,
      }} />
      {body()}
    </>
  );
}

/** What lies over the chat. One at a time, and only one for the whole list. */
type Open = { kind: 'message' | 'reactions' | 'media'; id: string };

function ChatRoom({ group, messages, blocking, onRefused }: {
  group: GroupView; messages: ReturnType<typeof useMessages>; blocking: ReturnType<typeof useBlockSender>; onRefused: () => void;
}) {
  const { t } = useTranslation(['chat', 'common']);
  const errorText = useChatErrorText();
  const colors = useColors();
  const bottomSpace = useBottomSpace();
  const headerHeight = useHeaderHeight();
  const { fontScale, height } = useWindowDimensions();
  const keyboardOpen = useKeyboardOpen();
  const today = useToday();
  const list = useRef<FlatList<ChatRow>>(null);

  const key = outboxKey(group.members.find((m) => m.isMe)?.id ?? '', group.id);
  const unsent = useUnsent(key);
  const pins = usePinned(group.id);
  const changes = useMessageChanges(group.id);
  const [open, setOpen] = useState<Open | null>(null);
  const outgoing = useOutgoing(key, group.id, onRefused);
  // `useOutgoing` gives new functions with every render. The rows get ones that stay, or each change would draw them all again.
  const latest = useRef(outgoing);
  useEffect(() => { latest.current = outgoing; });
  const retry = (clientId: string) => latest.current.retry(clientId);
  const readOnly = group.concert.status === 'cancelled';
  // Reacting and pinning count as writing.
  const canChange = !readOnly && group.status !== 'closed';
  const zone = deviceZone();
  // Kept by hand: the compiler does not, and new rows would draw every message again.
  const rows = useMemo(() => buildRows(messages.data ?? [], unsent, zone), [messages.data, unsent, zone]);

  useReadMarker(group.id, messages.data);
  useEffect(() => {
    if (messages.data) dropStored(key, new Set(messages.data.map((m) => m.id)));
  }, [messages.data, unsent, key]);

  const show = (next: Open) => {
    // The keyboard would cover the lower half of what opens.
    Keyboard.dismiss();
    setOpen(next);
  };
  const close = () => setOpen(null);
  const openMenu = (id: string) => show({ kind: 'message', id });
  const openReactions = (id: string) => show({ kind: 'reactions', id });
  const openMedia = (entry: ChatEntry) => {
    if (entry.media) show({ kind: 'media', id: entry.key });
  };
  const askToBlock = (sender: MessageView['sender']) => void blocking.ask(group, sender);
  const remove = async (clientId: string) => {
    const agreed = await confirm({
      title: t('message.removeTitle'), message: t('message.removeBody'), confirmLabel: t('common:actions.remove'), destructive: true,
    });
    if (agreed) latest.current.remove(clientId);
  };

  // Read from what is loaded, so it is never out of date, and closes when the message goes away. A photo can also be unsent.
  const chosen = open && open.kind !== 'media' ? messages.data?.find((m) => m.id === open.id) : undefined;
  const viewed = open?.kind === 'media' ? rows.find((row) => row.type === 'message' && row.key === open.id) : undefined;
  const viewedEntry = viewed?.type === 'message' ? viewed.entry : undefined;
  const isThere = open?.kind === 'media' ? !!viewedEntry?.media : open?.kind === 'reactions' ? !!chosen?.reactions.length : !!chosen;
  // Not only hidden: it would come back by itself with the next reaction.
  if (open && !isThere) setOpen(null);

  const demoNote = APP.isDemo && !readOnly
    ? <Text variant="small" color="textMuted" align="center" style={styles.demo}>{t('chat.demo')}</Text>
    : null;

  function conversation() {
    if (!messages.data && rows.length === 0) {
      return <ScrollView contentContainerStyle={{ flexGrow: 1 }}><QueryView query={messages}>{() => null}</QueryView></ScrollView>;
    }
    if (rows.length === 0) {
      return (
        <ScrollView keyboardShouldPersistTaps="handled">
          <StateMessage
            title={readOnly ? t('chat.noMessagesTitle') : t('chat.emptyTitle')}
            body={readOnly ? undefined : t('chat.emptyBody')}
          />
          {demoNote}
        </ScrollView>
      );
    }
    return (
      <FlatList
        ref={list}
        inverted
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => (item.type === 'day' ? <DayRow date={item.date} today={today} /> : (
          <ListItemMotion id={item.key}>
            <MessageRow
              row={item}
              canRetry={!readOnly}
              canChange={canChange}
              onMenu={openMenu}
              onPin={changes.pin}
              onReport={reportMessage}
              onBlock={askToBlock}
              onOpenMedia={openMedia}
              onOpenReactions={openReactions}
              onRetry={retry}
              onRemove={remove}
            />
          </ListItemMotion>
        ))}
        // The list is inverted, so its header sits below the newest message.
        ListHeaderComponent={demoNote ?? undefined}
        // And its footer above the oldest one.
        ListFooterComponent={!APP.isDemo && (messages.data?.length ?? 0) >= MESSAGES_SHOWN
          ? <Text variant="small" color="textMuted" align="center" style={styles.demo}>{t('chat.newestOnly', { count: MESSAGES_SHOWN })}</Text>
          : undefined}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      />
    );
  }

  // On a short phone or with very large text, the bars at the top and the keyboard would leave no room for the conversation.
  const crowded = keyboardOpen && (fontScale > 1.3 || height < SHORT_PHONE);

  return (
    <KeyboardAvoidingView
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
      style={[styles.fill, { backgroundColor: colors.background }]}>
      {crowded ? null : (
        <>
          <MeetingPointBar group={group} editable={!readOnly} />
          <PinnedBar groupId={group.id} pins={pins.data ?? []} />
        </>
      )}
      {/* A message keeps its client id as its key once stored, so it enters only once. */}
      <MotionList ids={messages.data && rows.map((row) => row.key)} virtualized>
        <View style={styles.fill}>{conversation()}</View>
      </MotionList>
      {blocking.error ? (
        <View style={styles.notice}><Notice tone="error" body={errorText(blocking.error)} /></View>
      ) : null}
      {changes.error && !readOnly ? (
        <View style={styles.notice}><Notice tone="error" body={errorText(changes.error)} /></View>
      ) : null}
      {messages.error && rows.length > 0 ? (
        <View style={styles.notice}><Notice tone="error" body={errorText(messages.error)} /></View>
      ) : null}
      {readOnly ? (
        <View style={[styles.notice, { paddingBottom: bottomSpace }]}>
          <Notice tone="warning" body={t('chat.readOnly')} />
        </View>
      ) : (
        <Composer
          draftKey={key}
          onSend={(text, media) => {
            outgoing.send(text, media);
            list.current?.scrollToOffset({ offset: 0, animated: true });
          }}
        />
      )}
      {open?.kind === 'message' && chosen ? (
        <MessageSheet
          message={chosen}
          onReact={canChange ? changes.react : undefined}
          onPin={canChange ? changes.pin : undefined}
          onReport={reportMessage}
          onBlock={askToBlock}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'reactions' && chosen?.reactions.length ? <ReactionsSheet reactions={chosen.reactions} onClose={close} /> : null}
      {viewedEntry?.media ? (
        <MediaViewer media={viewedEntry.media} title={viewedEntry.isMine ? t('message.you') : viewedEntry.sender.displayName} onClose={close} />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const READ_RETRY_MS = 3_000;

/** Marks the chat as read when it opens and when someone else's message arrives, once for each. A failure is tried once more. */
function useReadMarker(groupId: string, messages: MessageView[] | undefined) {
  const focused = useIsFocused();
  const { mutate: markRead } = useMarkRead();
  const loaded = messages !== undefined;
  const newestTheirs = messages?.findLast((m) => !m.isMine)?.id;
  useEffect(() => {
    if (!focused || !loaded) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    markRead(groupId, { onError: () => { retry = setTimeout(() => markRead(groupId), READ_RETRY_MS); } });
    return () => clearTimeout(retry);
  }, [focused, loaded, newestTheirs, groupId, markRead]);

  // Someone already chatting knows they were accepted: no other screen should announce it afterwards.
  const forgetAnswer = useAskedGroups((s) => s.forget);
  useEffect(() => { if (focused) forgetAnswer(groupId); }, [focused, groupId, forgetAnswer]);
}

function DayRow({ date, today }: { date: string; today: string }) {
  const { t } = useTranslation('chat');
  const locale = useLocale();
  const kind = dayKind(date, today);
  const label = kind === 'today' ? t('chat.today') : kind === 'yesterday' ? t('chat.yesterday') : shortDate(date, today, locale, 'short');
  return <Text variant="small" color="textMuted" align="center" accessibilityRole="header" style={styles.day}>{label}</Text>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { paddingHorizontal: space.screen, paddingVertical: space.md },
  day: { marginTop: space.xl, marginBottom: space.sm },
  demo: { paddingHorizontal: space.screen, paddingVertical: space.md },
  notice: { paddingHorizontal: space.screen, paddingVertical: space.sm },
});
