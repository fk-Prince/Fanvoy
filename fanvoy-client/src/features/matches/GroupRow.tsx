import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Swap } from '@/components/motion';
import { Avatar, Button, Icon, Notice, Text } from '@/components/ui';
import type { GroupView, MatchReason } from '@/domain/models';
import { useCancelRequest } from '@/hooks/queries';
import { useErrorText } from '@/hooks/useErrorText';
import { space, useColors } from '@/theme';

import { useAskedGroups } from './askedGroups';
import { listNames, organizerName, reasonText } from './text';

/** One group. The top part opens it; the request controls sit below, outside that touch area. */
export function GroupRow({ group, reasons, onAsk }: {
  group: GroupView;
  /** Left out for a group that is no longer among the suggestions. */
  reasons?: readonly MatchReason[];
  onAsk: (group: GroupView) => void;
}) {
  const { t, i18n } = useTranslation('matches');
  const colors = useColors();
  const sentences = reasons?.length ? reasons.map((r) => reasonText(r, t, i18n.language)) : reasons ? [t('reasons.none')] : [];
  const spots = t('row.spots', { count: group.openSpots });
  const names = listNames(group.members.map((m) => m.displayName), i18n.language);
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[group.name, ...sentences, t('row.members', { names }), spots].join('. ')}
        accessibilityHint={t('row.hint')}
        onPress={() => router.navigate({ pathname: '/group/[id]', params: { id: group.id } })}
        android_ripple={{ color: colors.divider }}
        style={({ pressed }) => [styles.open, pressed && { backgroundColor: colors.surface }]}>
        <View style={styles.name}>
          <Text variant="heading" style={{ flex: 1 }}>{group.name}</Text>
          <Icon name="forward" size={20} color="textMuted" />
        </View>
        {sentences.length ? (
          <View style={{ gap: space.sm }}>
            {sentences.map((sentence) => <Text key={sentence} color={reasons?.length ? 'text' : 'textMuted'}>{sentence}</Text>)}
          </View>
        ) : null}
        <View style={styles.members}>
          {group.members.map((member) => (
            <View key={member.id} style={styles.member}>
              <Avatar name={member.displayName} photoUri={member.photoUri} size={28} />
              <Text variant="small" style={{ flexShrink: 1 }}>{member.displayName}</Text>
            </View>
          ))}
        </View>
        <Text variant="small" color="textMuted">{spots}</Text>
      </Pressable>
      <RequestControls group={group} onAsk={onAsk} />
    </View>
  );
}

function RequestControls({ group, onAsk }: { group: GroupView; onAsk: (group: GroupView) => void }) {
  const { t } = useTranslation(['matches', 'common']);
  const errorText = useErrorText();
  const cancel = useCancelRequest();
  const forget = useAskedGroups((s) => s.forget);
  const { kind } = group.viewer;

  function controls() {
    switch (kind) {
      case 'none':
        return <Button kind="secondary" inline label={t('ask.action')} accessibilityHint={t('ask.hint', { group: group.name })} onPress={() => onAsk(group)} />;
      case 'requested':
      case 'waitlisted':
        return (
          <>
            <View style={styles.waiting} accessibilityLiveRegion="polite">
              <Icon name="clock" size={20} />
              <Text variant="strong" style={{ flex: 1 }}>
                {kind === 'requested' ? t('ask.waiting', { organizer: organizerName(group) }) : t('ask.waitlisted')}
              </Text>
            </View>
            {cancel.error ? <Notice tone="error" body={errorText(cancel.error)} /> : null}
            <Button
              kind="secondary" inline label={t('ask.cancel')} accessibilityHint={t('ask.cancelHint', { group: group.name })}
              loading={cancel.isPending}
              onPress={() => cancel.mutate(group.id, { onSuccess: () => forget(group.id) })}
            />
          </>
        );
      case 'declined':
        return <Text color="textMuted">{t('ask.declinedBefore')}</Text>;
      default:
        return null;
    }
  }

  return <Swap state={kind} style={styles.request}>{controls()}</Swap>;
}

const styles = StyleSheet.create({
  row: { paddingBottom: space.xl },
  open: { paddingHorizontal: space.screen, paddingTop: space.xl, paddingBottom: space.lg, gap: space.md },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  members: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.sm },
  member: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: '100%' },
  request: { paddingHorizontal: space.screen, gap: space.md },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
