import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { duration, easeOut, fadeIn, fadeOut } from '@/components/motion/tokens';
import { wordmark } from '@/components/wordmark';
import { APP } from '@/config/app';
import { brand, space } from '@/theme';

const HOP = 22;
const SYMBOL = 160;
const WORD_WIDTH = 200;
/** One letter after the other: quick, but still one at a time. */
const LETTER_STEP = 130;
const LETTER_TIME = 240;
/** The whole name, and a moment to look at it. */
const SHOWN_FOR = wordmark.letters.length * LETTER_STEP + LETTER_TIME + 300;
/** In case the symbol never reports that it loaded. */
const LOAD_LIMIT = 500;

/**
 * Covers the app while it loads. It starts as an exact copy of the native splash screen (same symbol, size and color),
 * then the pin lifts and lands until the first screen is ready, while the name appears below it letter by letter.
 * It plays again while someone signs out.
 */
export function Opening({ ready, isReplay }: { ready: boolean; isReplay: boolean }) {
  const still = useReducedMotion();
  const lift = useSharedValue(0);
  const [loaded, setLoaded] = useState(false);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (!loaded) {
      const timer = setTimeout(() => setLoaded(true), LOAD_LIMIT);
      return () => clearTimeout(timer);
    }
    void SplashScreen.hideAsync();
    const timer = setTimeout(() => setSeen(true), still ? duration.entrance : SHOWN_FOR);
    return () => clearTimeout(timer);
  }, [loaded, still]);

  useEffect(() => {
    if (still) return;
    lift.set(withRepeat(withSequence(
      withDelay(150, withTiming(-HOP, { duration: 320, easing: easeOut })),
      withTiming(0, { duration: 260, easing: Easing.in(Easing.quad) }),
      withDelay(250, withTiming(0, { duration: 0 })),
    ), -1));
  }, [still, lift]);

  const hop = useAnimatedStyle(() => ({ transform: [{ translateY: lift.get() }] }));
  if (ready && seen) return null;
  return (
    <Animated.View entering={isReplay ? fadeIn : undefined} exiting={fadeOut} style={styles.cover}>
      <StatusBar style="light" />
      <Animated.View style={hop}>
        <Image
          source={require('../../fanvoy-logo/symbol/fanvoy-symbol-pink.png')}
          style={styles.symbol}
          contentFit="contain"
          onLoadEnd={() => setLoaded(true)}
          accessibilityRole="image"
          accessibilityLabel={APP.name}
        />
      </Animated.View>
      {loaded ? <Word still={still} /> : null}
    </Animated.View>
  );
}

/** Decoration: the symbol already carries the name for screen readers. */
function Word({ still }: { still: boolean }) {
  const { x, y, width, height, letters } = wordmark;
  return (
    <View style={styles.word} aria-hidden pointerEvents="none">
      {letters.map((letter, index) => (
        <Animated.View
          key={letter}
          style={StyleSheet.absoluteFill}
          entering={still ? undefined : FadeInDown.duration(LETTER_TIME).delay(index * LETTER_STEP).easing(easeOut)
            .withInitialValues({ opacity: 0, transform: [{ translateY: 12 }] })}
        >
          <Svg width="100%" height="100%" viewBox={`${x} ${y} ${width} ${height}`}>
            <Path d={letter} fill={brand.white} />
          </Svg>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, backgroundColor: brand.plum, alignItems: 'center', justifyContent: 'center' },
  // The width of the native splash image in app.config.ts.
  symbol: { width: SYMBOL, height: SYMBOL },
  // Placed from the middle of the screen, so the symbol stays exactly where the native splash had it.
  word: {
    position: 'absolute', top: '50%', marginTop: SYMBOL / 2 + space.xl,
    width: WORD_WIDTH, height: WORD_WIDTH * wordmark.height / wordmark.width,
  },
});
