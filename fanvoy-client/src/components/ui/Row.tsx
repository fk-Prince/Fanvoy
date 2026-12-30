import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Switch, View } from 'react-native';

import { space, touch, useColors, type Colors } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** One line in a list. Separate rows with <Divider />, not with cards. Several details each get their own line. */
export function Row({ title, detail, value, leading, icon, onPress, color, accessibilityLabel, testID }: {
  title: string; detail?: string | readonly string[]; value?: string; leading?: ReactNode; icon?: IconName; onPress?: () => void;
  color?: keyof Colors; accessibilityLabel?: string; testID?: string;
}) {
  const colors = useColors();
  const details = [detail ?? []].flat().filter(Boolean);
  const content = (
    <>
      {leading ?? (icon ? <Icon name={icon} color={color} /> : null)}
      <View style={styles.words}>
        <Text color={color}>{title}</Text>
        {details.map((line) => <Text key={line} variant="small" color="textMuted">{line}</Text>)}
      </View>
      {value ? <Text variant="small" color="textMuted" style={styles.value}>{value}</Text> : null}
      {onPress ? <Icon name="forward" size={20} color="textMuted" /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row} accessible accessibilityLabel={accessibilityLabel}>{content}</View>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, ...details, value].filter(Boolean).join('. ')}
      onPress={onPress}
      android_ripple={{ color: colors.divider }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}>
      {content}
    </Pressable>
  );
}

export function SwitchRow({ title, detail, value, onChange, disabled }: {
  title: string; detail?: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  const colors = useColors();
  // The whole row can be tapped, because the switch alone is smaller than 48. Screen readers use the switch itself.
  return (
    <Pressable accessible={false} focusable={false} disabled={disabled} onPress={() => onChange(!value)} style={styles.row}>
      <View style={styles.words}>
        <Text>{title}</Text>
        {detail ? <Text variant="small" color="textMuted">{detail}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={title}
        accessibilityHint={detail}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        // Same ink as the other controls: a white thumb on pink has too little contrast.
        trackColor={{ true: colors.text, false: colors.outline }}
        ios_backgroundColor={colors.outline}
        // Android draws the track see-through and the thumb over its edge, so there the thumb must stand out from the page.
        thumbColor={Platform.OS === 'android' ? (value ? colors.text : colors.outline) : colors.background}
      />
    </Pressable>
  );
}

export function Divider({ inset = true }: { inset?: boolean }) {
  const colors = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.divider, marginHorizontal: inset ? space.screen : 0 }} />;
}

const styles = StyleSheet.create({
  row: {
    minHeight: touch + 8, flexDirection: 'row', alignItems: 'center', gap: space.lg,
    paddingHorizontal: space.screen, paddingVertical: space.lg,
  },
  words: { flex: 1, gap: space.xs },
  value: { maxWidth: '45%' },
});
