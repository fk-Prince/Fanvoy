import { router } from 'expo-router';
import { useEffect } from 'react';

import { services } from '@/services';

const PAGES = { chat: '/group/[id]/chat', group: '/group/[id]', concert: '/concert/[id]' } as const;

/** Opens the group, chat or concert that a tapped notification is about. Those pages check by themselves what this person may see. */
export function OpenedNotification() {
  useEffect(() => services.push?.onOpen(({ screen, id }) => {
    router.navigate({ pathname: PAGES[screen], params: { id } });
  }), []);
  return null;
}
