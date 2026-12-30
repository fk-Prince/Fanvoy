import { useState, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { radius, space, touch, type, useColors } from '@/theme';

import { Icon } from './Icon';
import { Text } from './Text';

export type TextFieldProps = Omit<TextInputProps, 'style'> & {
  label: string; hint?: string; error?: string; ref?: ComponentProps<typeof TextInput>['ref'];
  /** A control as wide as a finger needs, inside the field at its end. */
  end?: ReactNode;
};

export function TextField({ label, hint, error, multiline, onFocus, onBlur, ref, end, ...input }: TextFieldProps) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text variant="strong">{label}</Text>
      {hint ? <Text variant="small" color="textMuted">{hint}</Text> : null}
      <View style={styles.box}>
        <TextInput
          ref={ref}
          accessibilityLabel={error ? `${label}. ${error}` : label}
          accessibilityHint={hint}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          multiline={multiline}
          {...input}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          style={[
            styles.input,
            { color: colors.text, borderColor: error ? colors.error : focused ? colors.text : colors.outline },
            (focused || error) && styles.strong,
            multiline && styles.multiline,
            end ? styles.besideEnd : null,
          ]}
        />
        {end ? <View style={styles.end}>{end}</View> : null}
      </View>
      <FieldError message={error} />
    </View>
  );
}

/** Message under a field. Announced when it appears. */
export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <View style={styles.error} accessibilityLiveRegion="polite">
      <Icon name="error" size={18} color="error" />
      <Text variant="small" color="error" style={{ flex: 1 }}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  box: { marginTop: space.sm },
  input: {
    minHeight: touch + 4, borderWidth: 1, borderRadius: radius.field, paddingHorizontal: space.lg,
    paddingVertical: space.md, fontSize: type.body.fontSize, textAlign: 'auto',
  },
  strong: { borderWidth: 2, paddingHorizontal: space.lg - 1, paddingVertical: space.md - 1 },
  besideEnd: { paddingEnd: touch + space.sm },
  end: { position: 'absolute', top: 0, bottom: 0, end: space.xs, justifyContent: 'center' },
  multiline: { minHeight: 104, textAlignVertical: 'top' },
  error: { flexDirection: 'row', gap: space.xs, alignItems: 'center', marginTop: space.xs },
});
