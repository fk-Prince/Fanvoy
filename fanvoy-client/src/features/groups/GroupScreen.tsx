import { router, Stack, useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { IconButton, Loading, QueryView, StateMessage } from '@/components/ui';
import type { GroupView } from '@/domain/models';
import { useGroup, useLeaveGroup } from '@/hooks/queries';
import { confirm, showMenu, type MenuAction } from '@/lib/dialogs';
import { errorCode } from '@/lib/errors';
import { useColors } from '@/theme';

import { GroupContent } from './GroupContent';
import { useIsBelow } from './navigation';
import { goBackOr, SignInNeeded } from './shared';

export function GroupScreen({ groupId }: { groupId: string }) {
  const { t } = useTranslation(['groups', 'common']);
  const colors = useColors();
  const query = useGroup(groupId);
  const leave = useLeaveGroup(groupId);
  const chatIsBelow = useIsBelow('group/[id]/chat', groupId);

  // A refetch keeps the last data beside its error, so a block must win over what was loaded before it.
  const problem = query.error ? errorCode(query.error) : null;
  const gone = problem === 'not_found';
  const signedOut = problem === 'not_signed_in';
  const leaving = leave.isPending || leave.isSuccess;
  const group = gone || signedOut || leaving ? undefined : query.data;

  // Someone who was only looking can lose sight of a group by changing the ages in their own plan. The list they came
  // from no longer has it, so go back there instead of showing a problem.
  const focused = useIsFocused();
  const kind = query.data?.viewer.kind;
  const lostSight = gone && (kind === 'none' || kind === 'requested' || kind === 'waitlisted' || kind === 'declined');
  useEffect(() => {
    if (lostSight && focused) goBackOr('/trips');
  }, [lostSight, focused]);

  async function askToLeave(current: GroupView) {
    const heir = current.members.find((m) => !m.isMe);
    const message = !heir ? t('leaveConfirm.last')
      : current.viewer.kind === 'organizer' ? t('leaveConfirm.organizer', { name: heir.displayName })
        : t('leaveConfirm.member');
    const agreed = await confirm({
      title: t('leaveConfirm.title'), message, confirmLabel: t('leaveConfirm.confirm'), destructive: true,
    });
    if (!agreed) return;
    leave.mutate(undefined, {
      // The chat of a group they just left has nothing to go back to.
      onSuccess: () => (chatIsBelow() ? router.dismissTo('/chats') : goBackOr('/trips')),
    });
  }

  function openMenu(current: GroupView) {
    const actions: MenuAction[] = [{
      label: t('menu.report'),
      onPress: () => router.navigate({
        pathname: '/report', params: { targetType: 'group', targetId: current.id, name: current.name },
      }),
    }];
    if (current.viewer.kind === 'member' || current.viewer.kind === 'organizer') {
      actions.push({ label: t('menu.leave'), destructive: true, onPress: () => void askToLeave(current) });
    }
    showMenu(t('menu.title'), actions);
  }

  function body() {
    if (leaving || lostSight) return <Loading />;
    if (signedOut) return <SignInNeeded />;
    if (gone) {
      return (
        <StateMessage
          icon="info"
          title={t('notFound.title')}
          body={t('notFound.body')}
          action={{ label: t('notFound.action'), kind: 'primary', onPress: () => router.dismissTo('/') }}
        />
      );
    }
    return (
      <QueryView query={query}>
        {(data) => <GroupContent group={data} leaveError={leave.error} />}
      </QueryView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{
        headerRight: group
          ? () => <IconButton icon="more" label={t('common:actions.more')} onPress={() => openMenu(group)} />
          : undefined,
      }} />
      {body()}
    </View>
  );
}
