import { router, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { useSession } from '@/hooks/queries';

import { wasWelcomed } from './welcomed';

/**
 * Decides where the app opens. New people see Welcome before the tabs; a link to a concert or group still opens there.
 * Welcome takes the place of the tabs, so Back on Android closes the app instead of skipping it.
 */
export function FirstRun({ onReady }: { onReady: () => void }) {
  const session = useSession();
  const pathname = usePathname();
  const [openedAt] = useState(pathname);
  const decided = useRef(false);
  const waiting = session.isPending;
  const signedIn = !!session.data;

  useEffect(() => {
    if (waiting || decided.current) return;
    decided.current = true;
    void (async () => {
      if (openedAt === '/' && !signedIn && !(await wasWelcomed())) router.replace('/welcome');
      onReady();
    })();
  }, [waiting, signedIn, openedAt, onReady]);
  return null;
}
