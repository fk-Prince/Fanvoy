import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { radius, space, touch, useColors } from '@/theme';

/** Looks like the other fields and opens a list to choose from. */
export function PickField({ label, value, placeholder, onPress, disabled }: {
  label: string; value: string; placeholder: string; onPress: () => void; disabled?: boolean;
}) {
  const colors = useColors();
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="strong">{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}. ${value || placeholder}`}
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={onPress}
        android_ripple={{ color: colors.divider }}
        style={[styles.field, { borderColor: colors.outline }]}>
        <Text color={value ? 'text' : 'textMuted'} style={{ flex: 1 }}>{value || placeholder}</Text>
        <Icon name="expand" size={20} color="textMuted" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: touch + 4, borderWidth: 1, borderRadius: radius.field, paddingHorizontal: space.lg, paddingVertical: space.md,
    marginTop: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.sm, overflow: 'hidden',
  },
});
