import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Divider, Icon, QueryView, StateMessage, Text } from '@/components/ui';
import type { ConcertFilter } from '@/domain/models';
import { usePlaces } from '@/hooks/queries';
import { displayName, useLocale } from '@/i18n';
import { space, touch, useColors } from '@/theme';

import { SearchField } from './SearchField';

type Place = ConcertFilter['place'];
type PlaceItem = { place: NonNullable<Place>; name: string };
type PlaceSection = { title: string; data: PlaceItem[] };

/** Ignores case and accents, so "sao paulo" finds "São Paulo". */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function usePlaceName() {
  const { t } = useTranslation('concerts');
  const locale = useLocale();
  return (place: Place) => {
    if (!place) return t('filters.anywhere');
    return place.type === 'country' ? displayName('region', place.value, locale) : place.value;
  };
}

/** A searchable list instead of chips, because the number of cities only grows. */
export function PlacePicker({ value, onPick }: { value: Place; onPick: (place: Place) => void }) {
  const { t } = useTranslation('concerts');
  const locale = useLocale();
  const placeName = usePlaceName();
  const places = usePlaces();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');

  const toOptions = (type: 'city' | 'country', values: string[]): PlaceItem[] => values
    .map((item) => ({ place: { type, value: item }, name: placeName({ type, value: item }) }))
    .filter((option) => plain(option.name).includes(plain(query)))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.search}>
        <SearchField
          label={t('filters.placeSearch')}
          placeholder={t('filters.placeSearchPlaceholder')}
          value={query}
          onChange={setQuery}
        />
      </View>
      <QueryView query={places}>
        {(data) => {
          const sections: PlaceSection[] = [
            { title: t('filters.countries'), data: toOptions('country', data.countries) },
            { title: t('filters.cities'), data: toOptions('city', data.cities) },
          ].filter((section) => section.data.length > 0);
          return (
            <SectionList<PlaceItem, PlaceSection>
              sections={sections}
              keyExtractor={(option) => `${option.place.type}-${option.place.value}`}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              stickySectionHeadersEnabled={false}
              contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
              ListHeaderComponent={query ? undefined : (
                <PlaceOption name={placeName(null)} selected={value === null} onPress={() => onPick(null)} />
              )}
              ListEmptyComponent={(
                <StateMessage
                  title={t('filters.noPlaceTitle', { query: query.trim() })}
                  body={t('filters.noPlaceBody')}
                  action={{ label: t('search.clear'), onPress: () => setQuery('') }}
                />
              )}
              renderSectionHeader={({ section }) => <Text variant="heading" style={styles.sectionTitle}>{section.title}</Text>}
              ItemSeparatorComponent={Divider}
              renderItem={({ item }) => (
                <PlaceOption
                  name={item.name}
                  selected={value?.type === item.place.type && value.value === item.place.value}
                  onPress={() => onPick(item.place)}
                />
              )}
            />
          );
        }}
      </QueryView>
    </View>
  );
}

function PlaceOption({ name, selected, onPress }: { name: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={name}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      android_ripple={{ color: colors.divider }}
      style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.surface }]}>
      <Text variant={selected ? 'strong' : 'body'} style={{ flex: 1 }}>{name}</Text>
      {selected ? <Icon name="check" size={22} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  search: { paddingHorizontal: space.screen, paddingBottom: space.md },
  sectionTitle: { paddingHorizontal: space.screen, paddingTop: space.xl, paddingBottom: space.xs },
  option: {
    minHeight: touch + 4, flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.screen, paddingVertical: space.md,
  },
});
