import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import type { ConcertView } from '@/domain/models';
import { space, useColors } from '@/theme';

import { RowName } from './RowName';
import { StateTag } from './StateTag';
import { concertState, useConcertText } from './useConcertText';

export function ConcertRow({ concert, onPress }: { concert: ConcertView; onPress: () => void }) {
  const { t } = useTranslation('concerts');
  const colors = useColors();
  const { when } = useConcertText(concert);
  const state = concertState(concert);
  const { city, name: venue } = concert.venue;
  const place = venue ? t('cityAndVenue', { city, venue }) : city;
  const going = concert.joinable.ok ? t('going', { count: concert.goingCount }) : null;
  // Without this, a search for an artist could return a festival with no visible reason.
  const lineUp = concert.kind === 'festival'
    ? t('lineUpPreview', { artists: concert.artists.map((artist) => artist.name).join(', ') })
    : null;
  return (
    <Pressable
      testID={`concert-${concert.id}`}
      accessibilityRole="button"
      accessibilityLabel={[concert.name, state && t(`state.${state}`), place, when, lineUp, going].filter(Boolean).join('. ')}
      accessibilityHint={t('list.openHint')}
      onPress={onPress}
      android_ripple={{ color: colors.divider }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}>
      <RowName concert={concert} />
      {state ? <View style={styles.tag}><StateTag state={state} /></View> : null}
      <Text>{place}</Text>
      <Text variant="strong">{when}</Text>
      {lineUp ? <Text variant="small" color="textMuted" numberOfLines={2}>{lineUp}</Text> : null}
      {going ? <Text variant="small" color="textMuted">{going}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: space.screen, paddingVertical: space.xl, gap: space.sm },
  tag: { marginBottom: space.xs },
});
