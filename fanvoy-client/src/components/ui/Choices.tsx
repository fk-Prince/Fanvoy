import { Pressable, StyleSheet, View } from 'react-native';

import { PressScale } from '@/components/motion/PressScale';
import { SelectMark } from '@/components/motion/Swap';
import { radius, space, touch, useColors } from '@/theme';

import { Icon } from './Icon';
import { Text } from './Text';
import { FieldError } from './TextField';

export type Option<T extends string> = { value: T; label: string; hint?: string };

type Base<T extends string> = { label: string; hint?: string; error?: string; options: readonly Option<T>[] };

/** Pick one from a short list, written out as rows. */
export function RadioGroup<T extends string>({ label, hint, error, options, value, onChange }: Base<T> & {
  value: T | null; onChange: (value: T) => void;
}) {
  const colors = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      <GroupLabel label={label} hint={hint} />
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.hint ? `${option.label}. ${option.hint}` : option.label}
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(option.value)}
            android_ripple={{ color: colors.divider }}
            style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
            <View style={[styles.radio, { borderColor: selected ? colors.text : colors.outline }]}>
              <SelectMark selected={selected}><View style={[styles.dot, { backgroundColor: colors.text }]} /></SelectMark>
            </View>
            <View style={{ flex: 1, gap: space.xs }}>
              <Text variant={selected ? 'strong' : 'body'}>{option.label}</Text>
              {option.hint ? <Text variant="small" color="textMuted">{option.hint}</Text> : null}
            </View>
          </Pressable>
        );
      })}
      <FieldError message={error} />
    </View>
  );
}

/** Pick any number, or one, from short labels that wrap. */
export function ChipGroup<T extends string>({ label, hint, error, options, values, onToggle, single }: Base<T> & {
  values: readonly T[]; onToggle: (value: T) => void; single?: boolean;
}) {
  const colors = useColors();
  return (
    <View accessibilityRole={single ? 'radiogroup' : undefined} accessibilityLabel={label}>
      <GroupLabel label={label} hint={hint} />
      <View style={styles.chips}>
        {options.map((option) => {
          const selected = values.includes(option.value);
          return (
            <PressScale
              key={option.value}
              accessibilityRole={single ? 'radio' : 'checkbox'}
              accessibilityLabel={option.label}
              accessibilityState={{ checked: selected }}
              onPress={() => onToggle(option.value)}
              style={[styles.chip, selected
                ? { backgroundColor: colors.soft, borderColor: colors.text }
                : { borderColor: colors.outline }]}>
              <SelectMark selected={selected}><Icon name="check" size={18} /></SelectMark>
              <Text variant={selected ? 'strong' : 'body'} style={{ flexShrink: 1 }}>{option.label}</Text>
            </PressScale>
          );
        })}
      </View>
      <FieldError message={error} />
    </View>
  );
}

/** One statement to agree to. The whole line can be tapped. */
export function Checkbox({ label, error, checked, onChange, disabled }: {
  label: string; error?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean;
}) {
  const colors = useColors();
  return (
    <View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={error ? `${label} ${error}` : label}
        accessibilityState={{ checked, disabled: !!disabled }}
        disabled={disabled}
        onPress={() => onChange(!checked)}
        android_ripple={{ color: colors.divider }}
        style={[styles.row, styles.statement]}>
        <View style={[styles.box, { borderColor: error ? colors.error : checked ? colors.text : colors.outline }]}>
          <SelectMark selected={checked}><Icon name="check" size={18} /></SelectMark>
        </View>
        <Text style={{ flex: 1 }}>{label}</Text>
      </Pressable>
      <FieldError message={error} />
    </View>
  );
}

function GroupLabel({ label, hint }: { label: string; hint?: string }) {
  return (
    <View style={{ marginBottom: space.md, gap: space.xs }}>
      <Text variant="strong">{label}</Text>
      {hint ? <Text variant="small" color="textMuted">{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.lg },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  statement: { paddingVertical: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  chip: {
    minHeight: touch, borderWidth: 1.5, borderRadius: radius.tag, paddingHorizontal: space.lg, paddingVertical: space.sm,
    flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%',
  },
});
