import { Image } from 'expo-image';
import { View } from 'react-native';

import { useColors } from '@/theme';

import { Text } from './Text';

/** One visible character: a flag, or a letter or emoji with its accents, vowel signs, skin tone and joined parts. */
const FIRST_CHARACTER =
  /^(?:[\u{1F1E6}-\u{1F1FF}]{2}|.[\p{M}\u{1F3FB}-\u{1F3FF}]*(?:\u200D.[\p{M}\u{1F3FB}-\u{1F3FF}]*)*)/su;

/** First character of the name as a person sees it, in any script. */
export function initial(name: string): string {
  return (FIRST_CHARACTER.exec(name.trim())?.[0] ?? '?').toLocaleUpperCase();
}

/** Decorative: always shown next to the person's name. */
export function Avatar({ name, photoUri, size = 44 }: { name: string; photoUri: string | null; size?: number }) {
  const colors = useColors();
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (photoUri) return <Image source={photoUri} style={shape} contentFit="cover" accessible={false} />;
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[shape, { backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' }]}>
      <Text variant="strong" allowFontScaling={false} style={{ fontSize: size * 0.42, lineHeight: size * 0.56 }}>{initial(name)}</Text>
    </View>
  );
}
