import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Divider, FieldError, Icon, IconButton, Text, TextField, type Option } from '@/components/ui';
import { radius, space, touch, useColors } from '@/theme';

type Search = { label: string; noResults: string };
type Props = {
  label: string;
  /** Text for the current choice, or null to show the placeholder. */
  shown: string | null;
  placeholder: string;
  value: string | null;
  error?: string;
  /** Called only while the list is open, because long lists are slow to name. */
  getOptions: () => readonly Option<string>[];
  onChange: (value: string) => void;
  /** Turns on a search box for long lists. */
  search?: Search;
};

/** Picks one from a list too long to write out in the form. Looks like the other fields. */
export function SelectField({ label, shown, placeholder, value, error, getOptions, onChange, search }: Props) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="strong">{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[label, shown ?? placeholder, error].filter(Boolean).join('. ')}
        onPress={() => setOpen(true)}
        style={[styles.field, { borderColor: error ? colors.error : colors.outline }, error ? { borderWidth: 2 } : null]}>
        <Text color={shown ? 'text' : 'textMuted'} style={{ flex: 1 }}>{shown ?? placeholder}</Text>
        <Icon name="expand" size={20} color="textMuted" />
      </Pressable>
      <FieldError message={error} />
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="pageSheet"
        allowSwipeDismissal
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setOpen(false)}>
        <OptionList
          label={label} value={value} getOptions={getOptions} search={search}
          onClose={() => setOpen(false)}
          onPick={(next) => { onChange(next); setOpen(false); }}
        />
      </Modal>
    </View>
  );
}

/** Lets "Cote" find "Côte". */
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();

function OptionList({ label, value, getOptions, search, onClose, onPick }: {
  label: string; value: string | null; getOptions: Props['getOptions']; search?: Search;
  onClose: () => void; onPick: (value: string) => void;
}) {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const wanted = fold(query.trim());
  const options = getOptions().filter((o) => !wanted || fold(o.label).includes(wanted));
  return (
    // On Android the keyboard would cover the end of the list. The iOS list makes room by itself.
    <KeyboardAvoidingView
      behavior="padding"
      enabled={Platform.OS === 'android'}
      style={{ flex: 1, backgroundColor: colors.background, paddingTop: Platform.OS === 'ios' ? space.sm : insets.top }}>
      <View style={styles.header}>
        <Text variant="title" style={{ flex: 1 }}>{label}</Text>
        <IconButton icon="close" label={t('actions.close')} onPress={onClose} />
      </View>
      {search ? (
        <View style={styles.search}>
          <TextField label={search.label} value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search" />
        </View>
      ) : null}
      <FlatList
        data={options}
        keyExtractor={(o) => o.value}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
        ItemSeparatorComponent={Divider}
        ListEmptyComponent={search ? <Text color="textMuted" style={styles.none}>{search.noResults}</Text> : undefined}
        renderItem={({ item }) => {
          const selected = item.value === (value ?? '');
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={item.label}
              accessibilityState={{ checked: selected }}
              onPress={() => onPick(item.value)}
              android_ripple={{ color: colors.divider }}
              style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.surface }]}>
              <Text variant={selected ? 'strong' : 'body'} style={{ flex: 1 }}>{item.label}</Text>
              {selected ? <Icon name="check" size={20} /> : null}
            </Pressable>
          );
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: touch + 4, borderWidth: 1, borderRadius: radius.field, paddingHorizontal: space.lg, paddingVertical: space.md,
    marginTop: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.sm,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: space.screen, paddingEnd: space.sm, paddingVertical: space.sm },
  search: { paddingHorizontal: space.screen, paddingBottom: space.md },
  option: {
    minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.screen, paddingVertical: space.md,
  },
  none: { paddingHorizontal: space.screen, paddingVertical: space.lg },
});
