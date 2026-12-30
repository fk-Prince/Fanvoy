import { useWindowDimensions } from 'react-native';

import { Text } from '@/components/ui';
import type { ConcertView } from '@/domain/models';
import { space } from '@/theme';

import { rowNameSize } from './headline';

/** A concert's name in a full-width list row. Muted once nobody can join anymore. */
export function RowName({ concert }: { concert: ConcertView }) {
  const { width, fontScale } = useWindowDimensions();
  return (
    <Text variant="title" color={concert.joinable.ok ? 'text' : 'textMuted'} style={rowNameSize(concert.name, width - 2 * space.screen, fontScale)}>
      {concert.name}
    </Text>
  );
}
