import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { space } from '@/theme';

/**
 * Space below whatever sits at the bottom of a screen: a clear gap above the phone's own buttons or home indicator,
 * so nobody presses Back or Home by accident. Above the keyboard, which covers those, a small gap is enough.
 */
export function useBottomSpace(): number {
  const { bottom } = useSafeAreaInsets();
  return useKeyboardOpen() ? space.md : bottom + space.xl;
}
