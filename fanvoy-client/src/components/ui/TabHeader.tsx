import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { chooseTheme, space, useIsDark } from '@/theme';

import { IconButton } from './IconButton';
import { Text } from './Text';

/**
 * Switches between light and dark with one tap, and shows the one it switches to. Following the phone is a choice in
 * Settings. `onPlum` is for the plum field on Welcome, which looks the same in both themes.
 */
export function ThemeButton({ onPlum }: { onPlum?: boolean }) {
  const { t } = useTranslation();
  const dark = useIsDark();
  return (
    <IconButton
      testID="switch-theme"
      icon={dark ? 'light' : 'dark'}
      label={dark ? t('theme.toLight') : t('theme.toDark')}
      color={onPlum && !dark ? 'background' : 'text'}
      onPress={() => chooseTheme(dark ? 'light' : 'dark')}
    />
  );
}

/** The top of a tab: its name, with the theme button at the end of the line. */
export function TabHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={styles.line}>
      <View style={styles.words}>
        <Text variant="display">{title}</Text>
        {children}
      </View>
      <View style={styles.button}><ThemeButton /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  words: { flex: 1, gap: space.sm },
  // Lines the icon itself up with the screen margin and the title. The space around it is for the finger.
  button: { marginTop: -6, marginEnd: -space.md },
});
