import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Divider, HideWhileTyping, Icon, IconButton, Text, TextField, useBottomSpace } from '@/components/ui';
import { useLocale } from '@/i18n';
import { space, touch, useColors } from '@/theme';

export type PickOption = { value: string; label: string; detail?: string };
type Props = {
  title: string;
  searchLabel: string;
  options: readonly PickOption[];
  selected: readonly string[];
  /** Likely choices, listed right after the selected ones. */
  likely?: readonly string[];
  onChange: (selected: string[]) => void;
  onClose: () => void;
  /** Choosing one closes the list. The text names the row that clears the choice. */
  single?: { noneLabel: string };
};

/** Ignores case and accents, so "curacao" finds "Curaçao". */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

/** Full list with search. Mount it only while it is open: the order is fixed when it opens, so rows never jump. */
export function SearchPicker({ title, searchLabel, options, selected, likely = [], onChange, onClose, single }: Props) {
  const { t } = useTranslation(['profile', 'common']);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const bottomSpace = useBottomSpace();
  const locale = useLocale();
  const [query, setQuery] = useState('');
  const [ordered] = useState(() => {
    const rank = (value: string) => (selected.includes(value) ? 0 : likely.includes(value) ? 1 : 2);
    return [...options].sort((a, b) => rank(a.value) - rank(b.value) || a.label.localeCompare(b.label, locale));
  });

  const wanted = plain(query.trim());
  const shown = wanted
    ? ordered.filter((o) => plain(o.label).includes(wanted) || (o.detail !== undefined && plain(o.detail).includes(wanted)))
    : ordered;

  const choose = (value: string) => {
    if (single) {
      onChange([value]);
      onClose();
    } else {
      onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
    }
  };

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      {/* On Android the keyboard would cover the end of the list. The iOS list makes room by itself. */}
      <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === 'android'} style={{ flex: 1, backgroundColor: colors.background, paddingTop: Platform.OS === 'android' ? insets.top : space.md }}>
        <View style={styles.header}>
          <Text variant="title" style={{ flex: 1 }}>{title}</Text>
          <IconButton icon="close" label={t('common:actions.close')} onPress={onClose} />
        </View>
        <View style={styles.search}>
          <TextField label={searchLabel} value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing" />
        </View>
        <FlatList
          style={{ flex: 1 }}
          data={shown}
          extraData={selected}
          keyExtractor={(option) => option.value}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          initialNumToRender={14}
          contentContainerStyle={{ paddingBottom: single ? insets.bottom + space.xl : space.xl }}
          ItemSeparatorComponent={Divider}
          ListHeaderComponent={single && selected.length > 0 && !wanted ? (
            <>
              <Choice label={single.noneLabel} checked={false} single onPress={() => { onChange([]); onClose(); }} />
              <Divider />
            </>
          ) : undefined}
          ListEmptyComponent={<Text color="textMuted" style={styles.empty}>{t('setup.noMatches', { query: query.trim() })}</Text>}
          renderItem={({ item }) => (
            <Choice label={item.label} detail={item.detail} checked={selected.includes(item.value)} single={!!single} onPress={() => choose(item.value)} />
          )}
        />
        {single ? null : (
          <HideWhileTyping>
            <View style={[styles.footer, { borderTopColor: colors.divider, paddingBottom: bottomSpace }]}>
              <Button label={t('common:actions.done')} onPress={onClose} />
            </View>
          </HideWhileTyping>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Choice({ label, detail, checked, single, onPress }: {
  label: string; detail?: string; checked: boolean; single: boolean; onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole={single ? 'radio' : 'checkbox'}
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      accessibilityState={{ checked }}
      onPress={onPress}
      android_ripple={{ color: colors.divider }}
      style={({ pressed }) => [styles.choice, pressed && { backgroundColor: colors.surface }]}>
      <View style={{ flex: 1, gap: space.xs }}>
        <Text variant={checked ? 'strong' : 'body'}>{label}</Text>
        {detail ? <Text variant="small" color="textMuted">{detail}</Text> : null}
      </View>
      {checked ? <Icon name="check" /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: space.screen, paddingEnd: space.sm, paddingVertical: space.sm },
  search: { paddingHorizontal: space.screen, paddingBottom: space.md },
  choice: { minHeight: touch + 8, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.screen, paddingVertical: space.md },
  empty: { paddingHorizontal: space.screen, paddingVertical: space.xl },
  footer: { paddingHorizontal: space.screen, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
});
