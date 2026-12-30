import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { space, useColors } from '@/theme';

const WIDTHS = ['65%', '45%', '30%'] as const;

/** Placeholder rows while a list loads. A screen reader meets one item, "Loading", not a pile of empty rows. */
export function Skeleton({ rows = 5, avatar = false }: { rows?: number; avatar?: boolean }) {
  const { t } = useTranslation();
  const colors = useColors();
  const still = useReducedMotion();
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (still) return;
    pulse.set(withRepeat(withTiming(0.5, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(pulse);
  }, [pulse, still]);
  const breathing = useAnimatedStyle(() => ({ opacity: pulse.get() }));
  const fill = { backgroundColor: colors.divider };

  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('states.loading')}>
      <Animated.View style={breathing}>
        {Array.from({ length: rows }, (_, row) => (
          <View key={row} testID="skeleton-row" style={styles.row}>
            {avatar ? <View style={[styles.avatar, fill]} /> : null}
            <View style={styles.lines}>
              {WIDTHS.map((width, line) => <View key={width} style={[styles.line, line === 0 && styles.title, fill, { width }]} />)}
            </View>
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.lg, paddingHorizontal: space.screen, paddingVertical: space.xl },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  lines: { flex: 1, gap: space.md },
  line: { height: 14, borderRadius: 4 },
  title: { height: 22 },
});
