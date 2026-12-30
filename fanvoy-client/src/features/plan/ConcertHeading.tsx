import { useTranslation } from 'react-i18next';
import { useWindowDimensions, View } from 'react-native';

import { Text } from '@/components/ui';
import type { ConcertView } from '@/domain/models';
import { headlineSizes } from '@/features/concerts/headline';
import { space, type } from '@/theme';

import { useConcertDates } from './useConcertDates';

/** Which concert this plan is for: the name leads, then the day, then the place. */
export function ConcertHeading({ concert }: { concert: ConcertView }) {
  const { t } = useTranslation('plan');
  const dates = useConcertDates(concert);
  const { city, name: venue } = concert.venue;
  const { width, fontScale } = useWindowDimensions();
  const { name: fitted } = headlineSizes(concert.name, width - 2 * space.screen, fontScale);
  // Smaller only when large text would split a long word.
  const size = Math.min(type.display.fontSize, fitted.fontSize);
  const lineHeight = Math.round((size * fitted.lineHeight) / fitted.fontSize);
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="display" style={{ fontSize: size, lineHeight }}>{concert.name}</Text>
      <Text variant="strong">{dates}</Text>
      <Text color="textMuted">{venue ? t('concert.place', { venue, city }) : city}</Text>
    </View>
  );
}
