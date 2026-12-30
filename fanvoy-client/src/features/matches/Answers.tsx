import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Notice } from '@/components/ui';
import { useGroup } from '@/hooks/queries';
import { space } from '@/theme';

import { AcceptedMoment } from './AcceptedMoment';
import { useAskedGroups } from './askedGroups';
import { organizerName } from './text';

/** Watches one asked group and shows the moment of being accepted, once. */
export function AcceptedAnswer({ groupId }: { groupId: string }) {
  const { data: group } = useGroup(groupId);
  if (group?.viewer.kind !== 'member' && group?.viewer.kind !== 'organizer') return null;
  return <AcceptedMoment group={group} />;
}

/** Watches one asked group and says so when the answer was no. */
export function DeclinedAnswer({ groupId }: { groupId: string }) {
  const { t } = useTranslation(['matches', 'common']);
  const { data: group } = useGroup(groupId);
  const forget = useAskedGroups((s) => s.forget);
  if (group?.viewer.kind !== 'declined') return null;
  return (
    <View style={{ paddingHorizontal: space.screen, marginTop: space.lg }} accessibilityLiveRegion="polite">
      <Notice title={t('declined.title')} body={t('declined.body', { organizer: organizerName(group), group: group.name })}>
        <Button kind="secondary" inline label={t('common:actions.close')} onPress={() => forget(groupId)} />
      </Notice>
    </View>
  );
}
