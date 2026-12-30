import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/ui';
import { space } from '@/theme';

import { useHardwareBack } from './useHardwareBack';

/** One page inside Welcome, with a title and a way back on Android's own button too. While `busy` there is no way back. */
export function Step({ title, detail, onBack, busy, children }: {
  title: string; detail: ReactNode; onBack: () => void; busy: boolean; children: ReactNode;
}) {
  useHardwareBack(onBack, !busy);
  return (
    <View style={{ gap: space.xl }}>
      <View style={{ gap: space.sm }}>
        <Text variant="title">{title}</Text>
        {detail}
      </View>
      {children}
    </View>
  );
}
