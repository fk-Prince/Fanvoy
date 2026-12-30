import { Image } from 'expo-image';

import { APP } from '@/config/app';
import { useIsDark } from '@/theme';

/** The supplied logo files, unchanged. The dark version sits on light backgrounds, the white one on dark. */
export function Logo({ height = 56, onDark }: { height?: number; onDark?: boolean }) {
  const dark = useIsDark();
  const white = onDark ?? dark;
  return (
    <Image
      source={white
        ? require('../../fanvoy-logo/logo/fanvoy-logo-white-transparent.png')
        : require('../../fanvoy-logo/logo/fanvoy-logo-transparent.png')}
      style={{ height, aspectRatio: 4000 / 1110 }}
      contentFit="contain"
      accessible
      accessibilityRole="image"
      accessibilityLabel={APP.name}
    />
  );
}
