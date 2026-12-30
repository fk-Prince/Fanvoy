import { useTranslation } from 'react-i18next';
import { AccessibilityInfo } from 'react-native';

import type { Reaction } from '@/domain/models';
import { useReact, useSetPinned } from '@/hooks/queries';

/** Reacting to and pinning the messages of one group, with one place for what went wrong last. */
export function useMessageChanges(groupId: string) {
  const { t } = useTranslation('chat');
  const { mutate: sendReaction, reset: forgetReaction, error: reactionError } = useReact(groupId);
  const { mutate: sendPin, reset: forgetPin, error: pinError, isPending, variables } = useSetPinned(groupId);

  const react = (messageId: string, emoji: Reaction | null) => {
    forgetPin();
    sendReaction({ messageId, emoji });
  };
  const pin = (messageId: string, pinned: boolean) => {
    forgetReaction();
    sendPin({ messageId, pinned }, {
      // Someone who cannot see the bar change has no other sign that it worked.
      onSuccess: () => AccessibilityInfo.announceForAccessibility(pinned ? t('pins.pinnedNow') : t('pins.unpinnedNow')),
    });
  };
  return { react, pin, error: reactionError ?? pinError, pinningId: isPending ? variables.messageId : null };
}
