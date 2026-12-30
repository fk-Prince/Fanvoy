import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { PressScale } from '@/components/motion/PressScale';
import { radius, space, useColors } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type Props = {
  label: string;
  onPress: () => void;
  /** One `primary` per screen. */
  kind?: 'primary' | 'secondary' | 'quiet' | 'destructive';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  /** Shrink to the label instead of filling the row. */
  inline?: boolean;
  /** Only when the visible label changes too often to be read out. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
};

export function Button({ label, onPress, kind = 'primary', icon, loading, disabled, inline, accessibilityLabel = label, accessibilityHint, testID }: Props) {
  const colors = useColors();
  const inactive = disabled || loading;
  const text = kind === 'primary' ? 'onAccent' : kind === 'destructive' ? 'error' : 'text';
  return (
    <PressScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      android_ripple={{ color: colors.divider }}
      style={({ pressed }) => [
        styles.base,
        inline && styles.inline,
        kind === 'primary' && { backgroundColor: pressed ? colors.accentPressed : colors.accent },
        (kind === 'secondary' || kind === 'destructive') && { borderWidth: 1.5, borderColor: kind === 'destructive' ? colors.error : colors.outline },
        disabled && !loading && { opacity: 0.45 },
        pressed && kind !== 'primary' && Platform.OS === 'ios' && { opacity: 0.6 },
      ]}>
      {loading ? <ActivityIndicator color={colors[text]} /> : (
        <View style={styles.row}>
          {icon ? <Icon name={icon} size={20} color={text} /> : null}
          <Text variant="strong" color={text} align="center" style={styles.label}>{label}</Text>
        </View>
      )}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 52, borderRadius: radius.button, paddingHorizontal: space.xl, paddingVertical: space.md,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  inline: { alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  label: { flexShrink: 1 },
});
