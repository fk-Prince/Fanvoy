import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, StyleSheet, View } from 'react-native';

import { MapFrame, type PinMove } from '@/components/map/MapFrame';
import { Button, Divider, IconButton, Row, Screen, Text, TextField, useBottomSpace } from '@/components/ui';
import type { FoundPlace, Pin } from '@/domain/models';
import { usePlaceAt, usePlaceSearch } from '@/hooks/queries';
import { space, useColors } from '@/theme';

const PAUSE_MS = 400;

/** The words once typing pauses, so the free search is not asked after every letter. */
function usePaused(words: string): string {
  const [paused, setPaused] = useState(words);
  useEffect(() => {
    const timer = setTimeout(() => setPaused(words), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [words]);
  return paused;
}

const WORLD = { center: { latitude: 20, longitude: 0 }, zoom: 2 };

export type PinPickerProps = {
  title: string;
  /** Examples of what to search for. */
  placeholder: string;
  /** Where the map opens without a pin, and what the search prefers. Null shows the whole world. */
  near: Pin | null;
  pin: Pin | null;
  onClose: () => void;
  /** Also gets what is there, when the map knows. */
  onDone: (pin: Pin, place: FoundPlace | null) => void;
};

/**
 * Covers the screen with a map to choose a spot on. Searching does the same as tapping the map, so nobody needs to see
 * or touch the map.
 */
export function PinPicker({ title, placeholder, near: around, pin: saved, onClose, onDone }: PinPickerProps) {
  const { t } = useTranslation();
  const [near] = useState<Pin | null>(around && { latitude: around.latitude, longitude: around.longitude });
  const [start] = useState(saved ? { center: saved, zoom: 17 } : near ? { center: near, zoom: 14 } : WORLD);
  const [pin, setPin] = useState(saved);
  /** Set when the spot came from the search, which already knows its name. */
  const [found, setFound] = useState<FoundPlace | null>(null);
  const [move, setMove] = useState<PinMove | null>(null);
  const [words, setWords] = useState('');
  const searching = words.trim().length > 0;

  const lookUp = usePlaceAt(found ? null : pin);
  const place = found ?? (pin ? lookUp.data ?? null : null);
  const status = !pin ? t('map.tapMap')
    : place ? t('map.pinnedAt', { place: place.name })
      : lookUp.isFetching ? t('map.lookingUp') : t('map.pinned');

  const choose = (answer: FoundPlace) => {
    const spot = { latitude: answer.latitude, longitude: answer.longitude };
    setFound(answer);
    setPin(spot);
    setMove({ pin: spot, zoom: 17 });
    setWords('');
  };

  return (
    <Modal
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => (searching ? setWords('') : onClose())}>
      <Screen
        scroll={false}
        topInset
        // It is about the map, which the answers of a search cover.
        footer={searching ? undefined : (
          <>
            <Text variant="small" accessibilityLiveRegion="polite">{status}</Text>
            <Button testID="use-pin" label={t('map.usePin')} disabled={!pin} onPress={() => { if (pin) onDone(pin, place); }} />
          </>
        )}>
        <View style={styles.head}>
          <View style={styles.title}>
            <Text variant="title" accessibilityRole="header" style={styles.fill}>{title}</Text>
            <IconButton icon="close" label={t('actions.close')} onPress={onClose} />
          </View>
          <View style={styles.search}>
            <View style={styles.fill}>
              <TextField
                label={t('map.search')}
                placeholder={placeholder}
                value={words}
                onChangeText={setWords}
                autoCorrect={false}
                returnKeyType="search"
              />
            </View>
            {searching ? <IconButton icon="clear" label={t('map.clearSearch')} onPress={() => setWords('')} /> : null}
          </View>
        </View>
        <View style={styles.fill}>
          <MapFrame
            interactive
            {...start}
            pin={pin}
            move={move}
            onPin={(spot) => { setFound(null); setPin(spot); }}
          />
          {searching ? <Results words={words.trim()} near={near} onChoose={choose} /> : null}
        </View>
      </Screen>
    </Modal>
  );
}

/** Lies over the map while something is typed. */
function Results({ words, near, onChoose }: { words: string; near: Pin | null; onChoose: (place: FoundPlace) => void }) {
  const { t } = useTranslation();
  const colors = useColors();
  const bottomSpace = useBottomSpace();
  const asked = usePaused(words);
  const { data, error } = usePlaceSearch(asked, near);
  const settled = asked === words;
  const note = words.length < 2 ? t('map.searchShort') : settled && error ? t('map.searchFailed') : settled && data?.length === 0 ? t('map.searchNone') : t('map.searching');
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
      <FlatList
        data={settled ? data : undefined}
        keyExtractor={(place, index) => `${index}:${place.latitude},${place.longitude}`}
        renderItem={({ item }) => <Row icon="pin" title={item.name} detail={item.detail || undefined} onPress={() => onChoose(item)} />}
        ItemSeparatorComponent={Divider}
        ListEmptyComponent={<Text color="textMuted" accessibilityLiveRegion="polite" style={styles.note}>{note}</Text>}
        contentContainerStyle={{ paddingBottom: bottomSpace }}
        keyboardShouldPersistTaps="handled"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  head: { paddingHorizontal: space.screen, paddingTop: space.sm, paddingBottom: space.lg, gap: space.md },
  title: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  search: { flexDirection: 'row', alignItems: 'flex-end', gap: space.xs },
  note: { padding: space.screen },
});
