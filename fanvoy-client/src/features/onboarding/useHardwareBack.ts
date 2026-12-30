import { useEffect } from 'react';
import { BackHandler } from 'react-native';

/** Android's back button goes one step back inside Welcome instead of closing it. While `enabled` is false it does nothing. */
export function useHardwareBack(onBack: () => void, enabled: boolean): void {
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (enabled) onBack();
      return true;
    });
    return () => back.remove();
  }, [onBack, enabled]);
}
