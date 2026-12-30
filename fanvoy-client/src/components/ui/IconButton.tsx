import { StyleSheet } from 'react-native';

import { PressScale } from '@/components/motion/PressScale';
import { touch, useColors, type Colors } from '@/theme';

import { Icon, type IconName } from './Icon';

/** Icon-only control. The label is required because it is the only name a screen reader has. */
export function IconButton({ icon, label, onPress, color, disabled, testID }: {
  icon: IconName; label: string; onPress: () => void; color?: keyof Colors; disabled?: boolean; testID?: string;
}) {
  const colors = useColors();
  return (
    <PressScale
      to={0.9}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: colors.divider, borderless: true, radius: touch / 2 }}
      style={({ pressed }) => [styles.base, (pressed || disabled) && { opacity: 0.5 }]}>
      <Icon name={icon} color={color} />
    </PressScale>
  );
}

const styles = StyleSheet.create({ base: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center' } });
