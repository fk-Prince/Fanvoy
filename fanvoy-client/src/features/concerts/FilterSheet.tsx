import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Button, ChipGroup, DateField, Icon, IconButton, Screen, Text } from '@/components/ui';
import { localToday } from '@/domain/time';
import { radius, space, touch, useColors } from '@/theme';

import { activeFilterCount, NO_FILTERS, type Filters } from './filters';
import { PlacePicker, usePlaceName } from './PlacePicker';

type Props = { filters: Filters; onApply: (filters: Filters) => void; onClose: () => void };

/** Page sheet on iOS, full-screen dialog on Android. Nothing changes in the list until "Show concerts". */
export function FilterSheet({ visible, onClose, ...rest }: Props & { visible: boolean }) {
  const colors = useColors();
  const [choosingPlace, setChoosingPlace] = useState(false);
  const close = () => {
    setChoosingPlace(false);
    onClose();
  };
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal
      statusBarTranslucent
      navigationBarTranslucent
      backdropColor={colors.background}
      // Android's Back steps out of the place list first. A swipe on iOS has already closed the whole sheet.
      onRequestClose={() => (choosingPlace && Platform.OS === 'android' ? setChoosingPlace(false) : close())}>
      <SafeAreaProvider>
        <FilterForm {...rest} onClose={close} choosingPlace={choosingPlace} setChoosingPlace={setChoosingPlace} />
      </SafeAreaProvider>
    </Modal>
  );
}

/** Mounted only while the sheet is open, so every opening starts from the filters in use. */
function FilterForm({ filters, onApply, onClose, choosingPlace, setChoosingPlace }: Props & {
  choosingPlace: boolean; setChoosingPlace: (choosing: boolean) => void;
}) {
  const { t } = useTranslation(['concerts', 'common']);
  const [draft, setDraft] = useState(filters);
  const change = (part: Partial<Filters>) => setDraft((old) => ({ ...old, ...part }));

  if (choosingPlace) {
    return (
      <Screen scroll={false} topInset>
        <View style={styles.placeHeader}>
          <SheetHeader title={t('filters.place')} icon="back" closeLabel={t('common:actions.back')} onClose={() => setChoosingPlace(false)} />
        </View>
        <PlacePicker value={draft.place} onPick={(place) => { change({ place }); setChoosingPlace(false); }} />
      </Screen>
    );
  }

  return (
    <Screen
      topInset
      footer={(
        <>
          <Button testID="apply-filters" label={t('filters.apply')} onPress={() => { onApply(draft); onClose(); }} />
          {activeFilterCount(draft) > 0
            ? <Button kind="quiet" label={t('filters.clear')} onPress={() => setDraft(NO_FILTERS)} />
            : null}
        </>
      )}>
      <SheetHeader title={t('filters.title')} closeLabel={t('common:actions.close')} onClose={onClose} />
      <View style={styles.fields}>
        <ChipGroup
          single
          label={t('filters.kind')}
          options={[
            { value: 'all', label: t('filters.kindAll') },
            { value: 'single', label: t('filters.kindSingle') },
            { value: 'festival', label: t('filters.kindFestival') },
          ]}
          values={[draft.kind ?? 'all']}
          onToggle={(kind) => change({ kind: kind === 'all' ? null : kind })}
        />
        <PlaceField place={draft.place} onPress={() => setChoosingPlace(true)} />
        <View style={styles.dates}>
          <DateField
            label={t('filters.from')}
            value={draft.from}
            min={localToday()}
            onChange={(from) => change({ from, to: draft.to && draft.to < from ? null : draft.to })}
          />
          <DateField
            label={t('filters.to')}
            value={draft.to}
            min={draft.from ?? localToday()}
            onChange={(to) => change({ to })}
          />
          {draft.from || draft.to
            ? <Button kind="quiet" inline label={t('filters.clearDates')} onPress={() => change({ from: null, to: null })} />
            : null}
        </View>
      </View>
    </Screen>
  );
}

function SheetHeader({ title, icon = 'close', closeLabel, onClose }: {
  title: string; icon?: 'close' | 'back'; closeLabel: string; onClose: () => void;
}) {
  const button = <IconButton icon={icon} label={closeLabel} onPress={onClose} />;
  return (
    <View style={styles.header}>
      {icon === 'back' ? button : null}
      <Text variant="title" style={{ flex: 1 }}>{title}</Text>
      {icon === 'close' ? button : null}
    </View>
  );
}

/** Looks and reads like the date fields beside it. */
function PlaceField({ place, onPress }: { place: Filters['place']; onPress: () => void }) {
  const { t } = useTranslation('concerts');
  const colors = useColors();
  const name = usePlaceName()(place);
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="strong">{t('filters.place')}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('filters.place')}. ${name}`}
        onPress={onPress}
        style={[styles.field, { borderColor: colors.outline }]}>
        <Text style={{ flex: 1 }}>{name}</Text>
        <Icon name="forward" size={20} color="textMuted" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginEnd: -space.md },
  placeHeader: { paddingHorizontal: space.screen, paddingTop: space.lg, paddingBottom: space.md },
  fields: { marginTop: space.xl, gap: space.xxl },
  dates: { gap: space.lg },
  field: {
    minHeight: touch + 4, borderWidth: 1, borderRadius: radius.field, paddingHorizontal: space.lg, paddingVertical: space.md,
    marginTop: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.sm,
  },
});
