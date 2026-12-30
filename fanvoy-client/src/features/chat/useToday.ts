import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { localToday } from '@/domain/time';

/** Today's date on this device. Screens that stay open past midnight, or in the background, move on with it. */
export function useToday(): string {
  const [today, setToday] = useState(() => localToday());
  useEffect(() => {
    const update = () => setToday(localToday());
    const timer = setInterval(update, 60_000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') update(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);
  return today;
}
