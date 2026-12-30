import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { Appear, MotionList, Skeleton } from '@/components/motion';
import { Divider, Notice, OfflineBanner, QueryView, Screen, StateMessage, TabHeader, Tag, Text } from '@/components/ui';
import type { ChatPreview } from '@/domain/models';
import { useChats, useSession } from '@/hooks/queries';
import { useErrorText } from '@/hooks/useErrorText';
import { useIsOffline } from '@/hooks/useIsOffline';
import { useLocale } from '@/i18n';
import { space, useColors } from '@/theme';

import { messageText } from './messageText';
import { listTime } from './time';
import { useToday } from './useToday';

export function ChatsScreen() {
  const { t } = useTranslation(['chat', 'common']);
  const errorText = useErrorText();
  const colors = useColors();
  const offline = useIsOffline();
  const today = useToday();
  const session = useSession();
  const ready = !!session.data?.hasProfile;
  const chats = useChats(ready);
  const [refreshing, setRefreshing] = useState(false);
  // Rows of an account that just signed out must not stay on screen.
  const items = ready ? chats.data ?? [] : [];

  const loading = !offline && (session.isPending || (ready && !chats.data && !chats.error));

  const refresh = () => {
    setRefreshing(true);
    void chats.refetch().finally(() => setRefreshing(false));
  };

  const nothing = loading ? <Skeleton /> : (
    <QueryView query={session}>
      {(current) => {
        if (!current) {
          return (
            <StateMessage
              title={t('list.signedOutTitle')}
              body={t('list.signedOutBody')}
              action={{ label: t('list.signIn'), kind: 'primary', onPress: () => router.navigate('/welcome') }}
            />
          );
        }
        if (!current.hasProfile) {
          return (
            <StateMessage
              title={t('list.noProfileTitle')}
              body={t('list.noProfileBody')}
              action={{ label: t('list.finishProfile'), kind: 'primary', onPress: () => router.navigate('/profile-setup') }}
            />
          );
        }
        return (
          <QueryView query={chats} banner={false}>
            {() => (
              <StateMessage
                title={t('list.emptyTitle')}
                body={t('list.emptyBody')}
                action={{ label: t('list.findConcert'), kind: 'primary', onPress: () => router.navigate('/') }}
              />
            )}
          </QueryView>
        );
      }}
    </QueryView>
  );

  return (
    <Screen scroll={false} topInset>
      {/* A new list for each account, so the chats of the next one are a first load again. */}
      <MotionList key={session.data?.userId} ids={ready ? chats.data?.map((chat) => chat.groupId) : undefined} virtualized>
        <FlatList
          data={items}
          keyExtractor={(chat) => chat.groupId}
          renderItem={({ item, index }) => <Appear index={index}><ChatListRow chat={item} today={today} /></Appear>}
          ItemSeparatorComponent={Divider}
          ListHeaderComponent={(
            <View>
              <View style={styles.header}>
                <TabHeader title={t('common:tabs.chats')} />
                {items.length > 0 && chats.error ? <Notice tone="error" body={errorText(chats.error)} /> : null}
              </View>
              {offline && items.length > 0 ? <OfflineBanner /> : null}
            </View>
          )}
          ListEmptyComponent={nothing}
          contentContainerStyle={{ paddingBottom: space.xxl }}
          refreshControl={ready ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={colors.text}
              colors={[colors.text]}
              progressBackgroundColor={colors.surface}
            />
          ) : undefined}
        />
      </MotionList>
    </Screen>
  );
}

function ChatListRow({ chat, today }: { chat: ChatPreview; today: string }) {
  const { t } = useTranslation('chat');
  const locale = useLocale();
  const colors = useColors();
  const { lastMessage: last, unreadCount } = chat;
  const isUnread = unreadCount > 0;
  const time = last ? listTime(last.sentAt, today, locale) : null;
  const preview = !last ? t('list.noMessages')
    : last.isMine ? t('list.lastMine', { text: messageText(t, last) })
      : t('list.lastTheirs', { name: last.sender.displayName, text: messageText(t, last) });
  const readOnly = chat.readOnly ? t('list.readOnly') : null;

  return (
    <Pressable
      testID={`chat-${chat.groupId}`}
      accessibilityRole="button"
      accessibilityLabel={[
        chat.groupName, chat.concertName, isUnread ? t('list.unreadLabel', { count: unreadCount }) : null, preview, time, readOnly,
      ].filter(Boolean).join('. ')}
      onPress={() => router.navigate({ pathname: '/group/[id]/chat', params: { id: chat.groupId } })}
      android_ripple={{ color: colors.divider }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}>
      <View style={styles.line}>
        <Text variant="strong" numberOfLines={2} style={styles.grow}>{chat.groupName}</Text>
        {time ? <Text variant="small" color={isUnread ? 'text' : 'textMuted'}>{time}</Text> : null}
      </View>
      <Text variant="small" color="textMuted" numberOfLines={2}>{chat.concertName}</Text>
      <View style={[styles.line, { marginTop: space.xs }]}>
        <Text
          numberOfLines={2}
          color={isUnread ? 'text' : 'textMuted'}
          style={[styles.grow, isUnread && { fontWeight: '600' }]}>
          {preview}
        </Text>
        {isUnread ? <Tag tone="soft" label={t('list.unread', { count: unreadCount })} /> : null}
      </View>
      {readOnly ? <Text variant="small" color="textMuted">{readOnly}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.screen, paddingTop: space.lg, paddingBottom: space.md, gap: space.lg },
  row: { paddingHorizontal: space.screen, paddingVertical: space.lg, gap: space.xs },
  // Large text moves the time and the count to their own line instead of squeezing the words beside them.
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: space.md },
  grow: { flex: 1, minWidth: '60%' },
});
