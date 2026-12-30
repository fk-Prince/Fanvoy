import { useState, type ComponentProps } from 'react';
import { Pressable, type GestureResponderEvent } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { duration, easeOut, spring } from './tokens';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** A Pressable that shrinks slightly while held. Takes every Pressable prop. Not for rows that reach the screen edges. */
export function PressScale({ to = 0.97, style, onPressIn, onPressOut, ...rest }: ComponentProps<typeof Pressable> & { to?: number }) {
  const still = useReducedMotion();
  const scale = useSharedValue(1);
  const shrink = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  // An animated component cannot take a style function, so it is resolved here.
  const [pressed, setPressed] = useState(false);
  const own = typeof style === 'function' ? style({ pressed, hovered: false }) : style;

  const pressIn = (event: GestureResponderEvent) => {
    if (!still) scale.set(withTiming(to, { duration: duration.press, easing: easeOut }));
    setPressed(true);
    onPressIn?.(event);
  };
  const pressOut = (event: GestureResponderEvent) => {
    if (!still) scale.set(withSpring(1, spring));
    setPressed(false);
    onPressOut?.(event);
  };
  return <AnimatedPressable {...rest} onPressIn={pressIn} onPressOut={pressOut} style={[own, shrink]} />;
}
