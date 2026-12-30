import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Icon, IconButton } from '@/components/ui';
import { radius, space, touch, type, useColors } from '@/theme';

export function SearchField({ label, placeholder, value, onChange, testID }: {
  label: string; placeholder: string; value: string; onChange: (value: string) => void; testID?: string;
}) {
  const { t } = useTranslation('concerts');
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.field, { borderColor: focused ? colors.text : colors.outline }, focused && styles.focused]}>
      <Icon name="search" size={22} color="textMuted" />
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.accent}
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="search"
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        style={[styles.input, { color: colors.text }]}
      />
      {value ? <IconButton icon="clear" color="textMuted" label={t('search.clear')} onPress={() => onChange('')} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: touch + 4, flexDirection: 'row', alignItems: 'center', gap: space.md,
    borderWidth: 1, borderRadius: radius.field, paddingStart: space.lg,
  },
  focused: { borderWidth: 2, paddingStart: space.lg - 1 },
  input: { flex: 1, minHeight: touch, paddingVertical: space.sm, paddingEnd: space.sm, fontSize: type.body.fontSize, textAlign: 'auto' },
});
