import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { LayoutAnimationConfig, useReducedMotion } from 'react-native-reanimated';

import { fadeIn, fadeOut, grow } from './tokens';

/** Cross-fades its content when `state` changes. Content that updates within one state does not fade. */
export function Swap({ state, children, style }: { state: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const still = useReducedMotion();
  return (
    <LayoutAnimationConfig skipEntering>
      <Animated.View key={state} entering={still ? undefined : fadeIn} exiting={still ? undefined : fadeOut} style={style}>
        {children}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}

/** The check or dot of a choice. Grows in when chosen, not when the screen opens. Leaves at once, because the label moves into its place. */
export function SelectMark({ selected, children }: { selected: boolean; children: ReactNode }) {
  const still = useReducedMotion();
  return (
    <LayoutAnimationConfig skipEntering>
      {selected ? <Animated.View entering={still ? undefined : grow}>{children}</Animated.View> : null}
    </LayoutAnimationConfig>
  );
}
