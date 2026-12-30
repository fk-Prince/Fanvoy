import { Easing, FadeIn, FadeInDown, FadeOut, LinearTransition, ZoomIn } from 'react-native-reanimated';

/** Milliseconds. All shorter than AcceptedMoment, the one big moment in the app. */
export const duration = { press: 120, standard: 200, entrance: 300 } as const;

export const easeOut = Easing.bezier(0.22, 1, 0.36, 1);

/** Critically damped, so it settles without a visible bounce. */
export const spring = { duration: 300, dampingRatio: 1 } as const;

const STAGGER_STEP = 40;
/** Rows after this one start together with it, so a long list never waits. */
const STAGGER_CAP = 5;
export const staggerDelay = (index: number) => Math.min(Math.max(index, 0), STAGGER_CAP) * STAGGER_STEP;

const RISE = 8;

/*
 * These are entering and leaving animations, not styles that start at opacity 0:
 * the view's own style is always its final one, so content shows even if an animation never runs.
 */
export const rise = (delay = 0) =>
  FadeInDown.duration(duration.entrance).delay(delay).easing(easeOut)
    .withInitialValues({ opacity: 0, transform: [{ translateY: RISE }] });
export const fadeIn = FadeIn.duration(duration.standard).easing(easeOut);
export const fadeOut = FadeOut.duration(duration.press).easing(easeOut);
export const grow = ZoomIn.duration(duration.standard).easing(easeOut);
export const move = LinearTransition.springify(spring.duration).dampingRatio(spring.dampingRatio);
