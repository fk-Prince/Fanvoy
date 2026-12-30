import { createContext, createElement, use, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';

/*
 * Stand-in for react-native-reanimated in Jest, whose own mock does not load here. Never import it from the app.
 * Animations end at once. Entering, leaving and layout animations stay readable as props: { name, durationSet, delaySet }.
 */
export const device = { reducedMotion: false };

type Preset = { name: string; [setting: string]: unknown };
const SETTINGS = ['duration', 'delay', 'easing', 'withInitialValues', 'springify', 'dampingRatio'];
function preset(values: Preset): Preset {
  const setters = SETTINGS.map((name) => [name, (value: unknown) => preset({ ...values, [`${name}Set`]: value })]);
  return { ...values, ...Object.fromEntries(setters) };
}
export const FadeIn = preset({ name: 'FadeIn' });
export const FadeInDown = preset({ name: 'FadeInDown' });
export const FadeOut = preset({ name: 'FadeOut' });
export const ZoomIn = preset({ name: 'ZoomIn' });
export const LinearTransition = preset({ name: 'LinearTransition' });

const curve = () => 0;
export const Easing = { bezier: () => curve, in: () => curve, out: () => curve, inOut: () => curve, exp: curve, quad: curve };

export const useReducedMotion = () => device.reducedMotion;
export function useSharedValue<T>(initial: T) {
  const [shared] = useState(() => {
    let current = initial;
    return { get: () => current, set: (next: T) => { current = next; } };
  });
  return shared;
}
export const useAnimatedStyle = <T>(style: () => T) => style();
export const withTiming = <T>(value: T) => value;
export const withSpring = <T>(value: T) => value;
export const withDelay = <T>(_delay: number, value: T) => value;
export const withRepeat = <T>(value: T) => value;
export const withSequence = <T>(...values: T[]) => values[values.length - 1];
export const cancelAnimation = () => undefined;

/** Like the real one: views that mount together with the wrapper do not enter. */
const SkipEntering = createContext<{ skip: boolean } | null>(null);
export function LayoutAnimationConfig({ skipEntering = false, children }: { skipEntering?: boolean; children: ReactNode }) {
  const [state] = useState(() => {
    const value = { skip: skipEntering };
    return { value, done: () => { value.skip = false; } };
  });
  useEffect(() => state.done(), [state]);
  return createElement(SkipEntering, { value: state.value }, children);
}
function AnimatedView({ entering, ...rest }: { entering?: unknown }) {
  const config = use(SkipEntering);
  const [enters] = useState(() => !config?.skip);
  return createElement(View, { ...rest, entering: enters ? entering : undefined } as object);
}

const Animated = { View: AnimatedView, createAnimatedComponent: <T>(component: T) => component };
export default Animated;
