import { NativeTabs } from 'expo-router/native-tabs';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';

import { useChats, useSession } from '@/hooks/queries';
import { palettes, useColors } from '@/theme';

export default function TabsLayout() {
  const { t } = useTranslation();
  const colors = useColors();
  const session = useSession();
  const hasProfile = !!session.data?.hasProfile;
  const chats = useChats(hasProfile);
  const unread = (hasProfile ? chats.data ?? [] : []).reduce((sum, chat) => sum + chat.unreadCount, 0);
  return (
    <NativeTabs
      backgroundColor={colors.background}
      tintColor={colors.text}
      indicatorColor={colors.soft}
      iconColor={{ default: colors.textMuted, selected: colors.text }}
      labelStyle={{ default: { color: colors.textMuted }, selected: { color: colors.text } }}
      // Android would hide the names of the tabs that are not selected.
      labelVisibilityMode="labeled"
      // iOS always writes badges in white, which is hard to read on pink.
      badgeBackgroundColor={Platform.OS === 'ios' ? palettes.light.error : colors.accent}
      badgeTextColor={colors.onAccent}>
      <NativeTabs.Trigger name="index" disableTransparentOnScrollEdge>
        <NativeTabs.Trigger.Icon sf={{ default: 'music.note.list', selected: 'music.note.list' }} md="music_note" />
        <NativeTabs.Trigger.Label>{t('tabs.concerts')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="trips" disableTransparentOnScrollEdge>
        <NativeTabs.Trigger.Icon sf={{ default: 'suitcase', selected: 'suitcase.fill' }} md="luggage" />
        <NativeTabs.Trigger.Label>{t('tabs.trips')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="chats" disableTransparentOnScrollEdge>
        <NativeTabs.Trigger.Icon sf={{ default: 'bubble.left.and.bubble.right', selected: 'bubble.left.and.bubble.right.fill' }} md="forum" />
        <NativeTabs.Trigger.Label>{t('tabs.chats')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Badge hidden={unread === 0}>{String(unread)}</NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profile" disableTransparentOnScrollEdge>
        <NativeTabs.Trigger.Icon sf={{ default: 'person', selected: 'person.fill' }} md="person" />
        <NativeTabs.Trigger.Label>{t('tabs.profile')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
