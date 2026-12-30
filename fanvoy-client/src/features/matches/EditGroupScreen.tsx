import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { QueryView, Screen, StateMessage } from '@/components/ui';
import { useGroup, useUpdateGroup } from '@/hooks/queries';

import { GroupForm } from './GroupForm';
import { organizerName } from './text';

export function EditGroupScreen({ groupId }: { groupId: string }) {
  const { t } = useTranslation('matches');
  const query = useGroup(groupId);
  const update = useUpdateGroup(groupId);
  const group = query.data;

  const backToGroup = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/group/[id]', params: { id: groupId } });
  };

  if (!group) return <Screen padded={false}><QueryView query={query}>{() => null}</QueryView></Screen>;
  if (group.viewer.kind !== 'organizer') {
    return (
      <Screen padded={false}>
        <StateMessage
          title={t('form.organizerOnlyTitle')}
          body={t('form.organizerOnlyBody', { organizer: organizerName(group) })}
          action={{ label: t('form.backToGroup'), onPress: backToGroup }}
        />
      </Screen>
    );
  }
  return (
    <GroupForm
      initial={{ name: group.name, maximumMembers: group.maximumMembers }}
      memberCount={group.members.length}
      submitLabel={t('form.save')}
      pending={update.isPending}
      error={update.error}
      onSubmit={(values) => update.mutate(values, { onSuccess: backToGroup })}
    />
  );
}
