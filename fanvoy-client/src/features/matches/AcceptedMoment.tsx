import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Modal, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Button, Text } from '@/components/ui';
import type { GroupMemberView, GroupView } from '@/domain/models';
import { brand, space, useColors } from '@/theme';

import { useAskedGroups } from './askedGroups';
import { listNames, organizerName } from './text';

const FACE = 52;
const RING = 3;
const OVERLAP = 14;
/** How far one more face moves the row. */
const STEP = FACE + RING * 2 - OVERLAP;

/**
 * The one celebration in the app: the group makes room, and the viewer's own face joins the row.
 * Closing it marks the answer as seen, so no other screen shows it again.
 */
export function AcceptedMoment({ group, onDone }: { group: GroupView; onDone?: () => void }) {
  const { t, i18n } = useTranslation('matches');
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const others = group.members.filter((m) => !m.isMe);
  const organizer = organizerName(group);
  const concert = group.concert.name;
  const forget = useAskedGroups((s) => s.forget);

  const finish = () => {
    forget(group.id);
    onDone?.();
  };

  const open = (pathname: '/group/[id]' | '/group/[id]/chat') => {
    finish();
    // From the group page itself, navigate stays there instead of stacking a second copy.
    router.navigate({ pathname, params: { id: group.id } });
  };

  return (
    <Modal visible statusBarTranslucent navigationBarTranslucent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={finish}>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: brand.plum }}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + space.xxxl }]}>
          <Faces others={others} me={group.members.find((m) => m.isMe)} still={reducedMotion} />
          <View style={{ gap: space.sm }}>
            <Text variant="display" align="center" style={styles.onPlum}>{t('accepted.title')}</Text>
            <Text variant="title" align="center" style={styles.onPlum}>{group.name}</Text>
          </View>
          <Text align="center" style={styles.onPlum}>
            {others.length > 1
              ? t('accepted.body', { organizer, concert, people: listNames(others.map((m) => m.displayName), i18n.language) })
              : t('accepted.bodySmall', { organizer, concert })}
          </Text>
        </ScrollView>
        <View style={[styles.actions, { backgroundColor: colors.background, paddingBottom: insets.bottom + space.xl }]}>
          <Button label={t('accepted.hello')} onPress={() => open('/group/[id]/chat')} />
          <Button kind="quiet" label={t('accepted.group')} onPress={() => open('/group/[id]')} />
        </View>
      </View>
    </Modal>
  );
}

function Faces({ others, me, still }: { others: GroupMemberView[]; me: GroupMemberView | undefined; still: boolean }) {
  const joined = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) joined.set(withDelay(250, withTiming(1, { duration: 700, easing: Easing.out(Easing.exp) })));
  }, [joined, still]);

  const end = I18nManager.isRTL ? -1 : 1;
  const makeRoom = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - joined.get()) * end * (STEP / 2) }] }));
  const arrive = useAnimatedStyle(() => ({ opacity: joined.get(), transform: [{ translateX: (1 - joined.get()) * end * STEP * 2 }] }));

  return (
    <View style={styles.faces} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.others, makeRoom]}>
        {others.map((member, index) => <Face key={member.id} member={member} first={index === 0} ring={brand.plum} />)}
      </Animated.View>
      {me ? <Animated.View style={arrive}><Face member={me} first={others.length === 0} ring={brand.white} /></Animated.View> : null}
    </View>
  );
}

function Face({ member, first, ring }: { member: GroupMemberView; first: boolean; ring: string }) {
  return (
    <View style={[styles.face, { borderColor: ring, backgroundColor: ring }, !first && { marginStart: -OVERLAP }]}>
      <Avatar name={member.displayName} photoUri={member.photoUri} size={FACE} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.screen, paddingBottom: space.xxxl, gap: space.xl },
  onPlum: { color: brand.white },
  actions: { paddingHorizontal: space.screen, paddingTop: space.lg, gap: space.sm },
  faces: { flexDirection: 'row', justifyContent: 'center' },
  others: { flexDirection: 'row' },
  face: { borderWidth: RING, borderRadius: FACE },
});
