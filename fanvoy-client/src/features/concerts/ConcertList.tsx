import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, StyleSheet, View } from 'react-native';

import { Appear, MotionList, Skeleton } from '@/components/motion';
import { Button, Divider, Loading, Notice, OfflineBanner, QueryView, Screen, StateMessage, TabHeader, Text } from '@/components/ui';
import { APP } from '@/config/app';
import { useConcerts } from '@/hooks/queries';
import { useErrorText } from '@/hooks/useErrorText';
import { useIsOffline } from '@/hooks/useIsOffline';
import { space } from '@/theme';

import { ConcertRow } from './ConcertRow';
import { activeFilterCount, NO_FILTERS } from './filters';
import { FilterSheet } from './FilterSheet';
import { PullToRefresh, usePullToRefresh } from './PullToRefresh';
import { SearchField } from './SearchField';
import { useDebounced } from './useDebounced';

const openNewConcert = () => router.navigate('/concert/new');

export function ConcertList() {
  const { t } = useTranslation(['concerts', 'common']);
  const errorText = useErrorText();
  const offline = useIsOffline();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const query = useDebounced(search.trim());
  const concerts = useConcerts({ query, ...filters });
  const pull = usePullToRefresh(concerts.refetch);
  const items = concerts.data ?? [];
  const active = activeFilterCount(filters);
  const waiting = !concerts.data && !concerts.error && !offline;

  const header = (
    <View>
      <View style={styles.header}>
        <TabHeader title={t('common:tabs.concerts')}>
          {APP.isDemo ? <Text variant="small" color="textMuted">{t('common:demo.banner')}</Text> : null}
        </TabHeader>
        <SearchField
          testID="concert-search"
          label={t('search.label')}
          placeholder={t('search.placeholder')}
          value={search}
          onChange={setSearch}
        />
        <View style={styles.filters}>
          <Button
            testID="open-filters"
            inline
            kind="secondary"
            icon="filter"
            label={active ? t('filters.openActive', { count: active }) : t('filters.open')}
            onPress={() => setFiltering(true)}
          />
          <Button testID="add-concert" inline kind="secondary" icon="add" label={t('form.add')} onPress={openNewConcert} />
          {active ? <Button inline kind="quiet" label={t('filters.clear')} onPress={() => setFilters(NO_FILTERS)} /> : null}
        </View>
        {concerts.isError && concerts.data
          ? <Notice tone="error" body={errorText(concerts.error)} />
          : null}
        {waiting || items.length > 0 ? (
          // While loading, an empty line keeps the place, so the rows do not move down when the count arrives.
          <Text variant="small" color="textMuted" accessible={!waiting} accessibilityLiveRegion="polite">
            {waiting ? ' ' : t('list.count', { count: items.length })}
          </Text>
        ) : null}
      </View>
      {offline && items.length > 0 ? <OfflineBanner /> : null}
    </View>
  );

  return (
    <Screen scroll={false} topInset>
      {/* No ListItemMotion: rows that a search or a filter brings in should simply be there. */}
      <MotionList ids={concerts.data?.map((concert) => concert.id)} virtualized>
        <FlatList
          data={items}
          keyExtractor={(concert) => concert.id}
          renderItem={({ item, index }) => (
            <Appear index={index}>
              <ConcertRow concert={item} onPress={() => router.navigate({ pathname: '/concert/[id]', params: { id: item.id } })} />
            </Appear>
          )}
          ItemSeparatorComponent={Divider}
          ListHeaderComponent={header}
          // While a new search runs, the old empty answer says nothing about the new words.
          ListEmptyComponent={waiting ? <Skeleton /> : concerts.isPlaceholderData ? <Loading /> : (
            <QueryView
              query={concerts}
              isEmpty={() => true}
              empty={(
                <>
                  <NoConcerts
                    query={query}
                    filtered={active > 0}
                    onClear={() => { setSearch(''); setFilters(NO_FILTERS); }}
                  />
                  <View style={styles.missing}>
                    <Text>{t('list.missing')}</Text>
                    <Button inline kind="secondary" icon="add" label={t('list.addMissing')} onPress={openNewConcert} />
                  </View>
                </>
              )}>
              {() => null}
            </QueryView>
          )}
          contentContainerStyle={{ paddingBottom: space.xxl }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<PullToRefresh {...pull} />}
        />
      </MotionList>
      <FilterSheet visible={filtering} filters={filters} onApply={setFilters} onClose={() => setFiltering(false)} />
    </Screen>
  );
}

function NoConcerts({ query, filtered, onClear }: { query: string; filtered: boolean; onClear: () => void }) {
  const { t } = useTranslation('concerts');
  if (!query && !filtered) return <StateMessage title={t('list.emptyTitle')} body={t('list.emptyBody')} />;
  if (!query) {
    return (
      <StateMessage
        title={t('list.noMatchTitle')}
        body={t('list.noMatchBody')}
        action={{ label: t('filters.clear'), onPress: onClear }}
      />
    );
  }
  return (
    <StateMessage
      title={t('list.noMatchQueryTitle', { query })}
      body={filtered ? t('list.noMatchBothBody') : t('list.noMatchQueryBody')}
      action={{ label: filtered ? t('list.clearBoth') : t('list.clearSearch'), onPress: onClear }}
    />
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.screen, paddingTop: space.lg, paddingBottom: space.sm, gap: space.lg },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  missing: { paddingHorizontal: space.screen, paddingBottom: space.xxl, gap: space.md },
});
