import { randomUUID } from 'expo-crypto';
import { AccessibilityInfo, Platform } from 'react-native';

import type { MessageMedia } from '@/domain/models';
import { useSendMessage } from '@/hooks/queries';
import { useIsOffline } from '@/hooks/useIsOffline';
import i18n from '@/i18n';
import { errorCode } from '@/lib/errors';
import type { ErrorCode } from '@/services/types';

import { enqueue, findUnsent, markFailed, markSending, markSent, removeUnsent } from './outbox';

/**
 * A send with no answer after this long is shown as failed. Trying again is safe: the client id stays the same.
 * Uploads get a little more than the service gives them, because a photo is made smaller first.
 */
const SEND_TIMEOUT_MS = { text: 20_000, photo: 75_000, video: 5.5 * 60_000 };

/** The upload that others in the same chat wait for. It outlives the screen, just like the sending itself. */
const uploads = new Map<string, Promise<void>>();

/** Sending, retrying and removing messages for one person in one group. `onRefused` runs when the service says no. */
export function useOutgoing(key: string, groupId: string, onRefused: () => void) {
  const { mutateAsync } = useSendMessage(groupId);
  const offline = useIsOffline();

  const fail = (clientId: string, code: ErrorCode) => {
    if (findUnsent(key, clientId)?.status !== 'sending') return;
    markFailed(key, clientId, code);
    // Android announces the live region in the message row by itself.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(i18n.t('chat:message.notSentAnnouncement'));
  };

  /** Settles when the message is sent or shown as failed, and never throws. */
  const deliver = async (clientId: string) => {
    const item = findUnsent(key, clientId);
    // While it waited, the person may have signed out.
    if (item?.status !== 'sending') return;
    const { text, media } = item;
    const upload = async () => {
      try {
        const stored = await mutateAsync(media ? { clientId, text, media } : { clientId, text });
        markSent(key, clientId, stored.id);
      } catch (error) {
        const code = errorCode(error);
        // The text for `invalid` is about forms. Here it means that the file is gone, or is no photo or video.
        fail(clientId, media && code === 'invalid' ? 'media_unreadable' : code);
        if (code !== 'network') onRefused();
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<void>((resolve) => {
      timer = setTimeout(() => { fail(clientId, 'network'); resolve(); }, SEND_TIMEOUT_MS[media?.kind ?? 'text']);
    });
    await Promise.race([upload(), tooLong]);
    clearTimeout(timer);
  };

  /** Photos and videos go one after another, so that they arrive in order and do not slow each other down. Text never waits. */
  const start = (clientId: string) => {
    if (offline) {
      fail(clientId, 'network');
      return;
    }
    if (!findUnsent(key, clientId)?.media) {
      void deliver(clientId);
      return;
    }
    const waiting = uploads.get(key);
    const mine = waiting ? waiting.then(() => deliver(clientId)) : deliver(clientId);
    uploads.set(key, mine);
    void mine.then(() => { if (uploads.get(key) === mine) uploads.delete(key); });
  };

  return {
    /** Each photo or video becomes a message of its own. The text goes with the first one. */
    send: (text: string, media: MessageMedia[]) => {
      const createdAt = new Date().toISOString();
      const items = (media.length > 0 ? media : [null]).map((one, index) =>
        ({ clientId: randomUUID(), text: index === 0 ? text : '', media: one, createdAt }));
      enqueue(key, items);
      for (const item of items) start(item.clientId);
    },
    retry: (clientId: string) => {
      if (findUnsent(key, clientId)?.status !== 'failed') return;
      markSending(key, clientId);
      start(clientId);
    },
    remove: (clientId: string) => removeUnsent(key, clientId),
  };
}
