import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { GroupView, MessageView } from '@/domain/models';
import { useBlock } from '@/hooks/queries';
import { confirm } from '@/lib/dialogs';

type Sender = MessageView['sender'];

export const reportMessage = (messageId: string, sender: Sender) =>
  router.navigate({ pathname: '/report', params: { targetType: 'message', targetId: messageId, name: sender.displayName } });

/**
 * Blocking the sender of a message, after a question that says what it ends. `leaving` is true while the viewer is on the
 * way out of the shared group: the screen must then show nothing of it. Keep this where it stays mounted, for `error`.
 */
export function useBlockSender() {
  const { t } = useTranslation(['chat', 'common']);
  const { mutateAsync, error } = useBlock();
  const [leaving, setLeaving] = useState(false);

  async function ask(group: GroupView, sender: Sender) {
    // Someone may have left the group while their messages remain. Blocking them then ends nothing here.
    const shared = group.members.some((m) => m.id === sender.id);
    // The organizer stays and the other person is removed; anyone else leaves the group themselves.
    const organizes = group.viewer.kind === 'organizer';
    const leaves = shared && !organizes;
    const agreed = await confirm({
      title: t('block.title', { name: sender.displayName }),
      message: !shared ? t('block.body')
        : organizes ? t('block.bodyOrganizer', { name: sender.displayName, group: group.name })
          : t('block.bodyShared', { group: group.name }),
      confirmLabel: t('common:actions.block'),
      destructive: true,
    });
    if (!agreed) return;
    if (leaves) setLeaving(true);
    try {
      await mutateAsync(sender.id);
      if (leaves) router.dismissTo('/chats');
    } catch {
      // The screen shows `error`.
      setLeaving(false);
    }
  }
  return { ask, leaving, error };
}
