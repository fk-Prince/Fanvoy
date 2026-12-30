import { useColorScheme } from 'react-native';

import { useThemeChoice } from './choice';
import { palettes, type Colors } from './tokens';

export * from './choice';
export * from './tokens';

/** The look on screen: what the person chose in Settings, or the phone's own when they did not choose. */
export function useIsDark(): boolean {
  const phone = useColorScheme();
  const choice = useThemeChoice((state) => state.choice);
  return (choice === 'system' ? phone : choice) === 'dark';
}

export function useColors(): Colors {
  return useIsDark() ? palettes.dark : palettes.light;
}
