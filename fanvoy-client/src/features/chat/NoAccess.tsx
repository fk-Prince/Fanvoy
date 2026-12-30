import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Screen, StateMessage } from '@/components/ui';
import type { GroupView } from '@/domain/models';
import { SignInNeeded } from '@/features/groups/shared';
import { errorCode } from '@/lib/errors';

export type Access = 'ok' | 'removed' | 'requested' | 'member' | 'gone' | 'signedOut';

/** What the viewer may see, from the freshest answer: an error wins over older data still on screen. */
export function groupAccess(group: { data: GroupView | undefined; error: unknown }, memberOnlyError?: unknown): Access {
  const problem = group.error ? errorCode(group.error) : null;
  if (problem === 'not_signed_in') return 'signedOut';
  if (problem === 'not_found') return 'gone';
  const kind = group.data?.viewer.kind;
  if (kind === 'removed') return 'removed';
  if (kind === 'requested') return 'requested';
  const isMember = kind === 'member' || kind === 'organizer';
  if (kind && !isMember) return 'member';
  if (memberOnlyError && errorCode(memberOnlyError) === 'not_allowed') return isMember ? 'removed' : 'member';
  return 'ok';
}

/** Shown instead of member-only content: what happened, and the way back. */
export function NoAccess({ access, groupId }: { access: Exclude<Access, 'ok'>; groupId: string }) {
  const { t } = useTranslation('chat');
  if (access === 'signedOut') return <Screen padded={false}><SignInNeeded /></Screen>;
  const toChats = { label: t('access.goToChats'), onPress: () => router.dismissTo('/chats') };
  const toGroup = {
    label: t('access.seeGroup'),
    onPress: () => router.replace({ pathname: '/group/[id]', params: { id: groupId } }),
  };
  const content = {
    removed: { title: t('access.removedTitle'), body: t('access.removedBody'), action: toChats },
    gone: { title: t('access.goneTitle'), body: t('access.goneBody'), action: toChats },
    member: { title: t('access.memberTitle'), body: t('access.memberBody'), action: toGroup },
    requested: { title: t('access.memberTitle'), body: t('access.requestedBody'), action: toGroup },
  }[access];
  return <Screen padded={false}><StateMessage {...content} /></Screen>;
}
