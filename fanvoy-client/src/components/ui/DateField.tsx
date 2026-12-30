import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatDate, localToday } from '@/domain/time';
import { useLocale } from '@/i18n';
import { radius, space, touch, useColors } from '@/theme';

import { Button } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';
import { FieldError } from './TextField';

const toLocalDate = (date: string): Date => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
};

type Common = { label: string; hint?: string; error?: string };

/** Calendar date (`YYYY-MM-DD`) with the platform's own picker. */
export function DateField({ value, onChange, min, max, initial, ...field }: Common & {
  value: string | null; onChange: (date: string) => void; min?: string; max?: string;
  /** Where the picker opens when nothing is chosen yet. */
  initial?: string;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  return (
    <PickerField
      {...field}
      mode="date"
      icon="calendar"
      shown={value ? formatDate(value, locale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : null}
      placeholder={t('form.chooseDate')}
      start={toLocalDate(value ?? initial ?? min ?? localToday())}
      min={min ? toLocalDate(min) : undefined}
      max={max ? toLocalDate(max) : undefined}
      onPick={(d) => onChange(localToday(d))}
    />
  );
}

export type ClockTime = { hour: number; minute: number };

/** Wall-clock time. The caller decides which time zone it belongs to and says so in the hint. */
export function TimeField({ value, onChange, ...field }: Common & { value: ClockTime | null; onChange: (time: ClockTime) => void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  // A fixed day without a clock change: on the day clocks go forward, the skipped hour could not be chosen.
  const start = new Date(2026, 0, 15, value?.hour ?? 18, value?.minute ?? 0);
  return (
    <PickerField
      {...field}
      mode="time"
      icon="clock"
      shown={value ? new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(start) : null}
      placeholder={t('form.chooseTime')}
      start={start}
      onPick={(d) => onChange({ hour: d.getHours(), minute: d.getMinutes() })}
    />
  );
}

function PickerField({ label, hint, error, mode, icon, shown, placeholder, start, min, max, onPick }: Common & {
  mode: 'date' | 'time'; icon: 'calendar' | 'clock'; shown: string | null; placeholder: string; start: Date; min?: Date; max?: Date;
  onPick: (date: Date) => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Date | null>(null);

  const open = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: start, mode, minimumDate: min, maximumDate: max,
        onValueChange: (_event, date) => onPick(date),
      });
    } else {
      setDraft(start);
    }
  };

  return (
    <View style={{ gap: space.xs }}>
      <Text variant="strong">{label}</Text>
      {hint ? <Text variant="small" color="textMuted">{hint}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[label, shown ?? placeholder, error].filter(Boolean).join('. ')}
        accessibilityHint={hint}
        onPress={open}
        style={[styles.field, { borderColor: error ? colors.error : colors.outline }, error ? { borderWidth: 2 } : null]}>
        <Text color={shown ? 'text' : 'textMuted'} style={{ flex: 1 }}>{shown ?? placeholder}</Text>
        <Icon name={icon} size={20} color="textMuted" />
      </Pressable>
      <FieldError message={error} />
      {Platform.OS === 'ios' ? (
        <Modal visible={draft !== null} transparent animationType="slide" onRequestClose={() => setDraft(null)}>
          <Pressable style={styles.backdrop} accessibilityRole="button" accessibilityLabel={t('actions.close')} onPress={() => setDraft(null)} />
          <View style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + space.xl }]}>
            <DateTimePicker
              value={draft ?? start} mode={mode} display="spinner" minimumDate={min} maximumDate={max}
              onValueChange={(_event, date) => setDraft(date)}
            />
            <Button label={t('actions.done')} onPress={() => { if (draft) onPick(draft); setDraft(null); }} />
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: touch + 4, borderWidth: 1, borderRadius: radius.field, paddingHorizontal: space.lg, paddingVertical: space.md,
    marginTop: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.sm,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(28, 4, 15, 0.5)' },
  sheet: { paddingHorizontal: space.screen, paddingTop: space.lg, borderTopStartRadius: radius.card, borderTopEndRadius: radius.card },
});
