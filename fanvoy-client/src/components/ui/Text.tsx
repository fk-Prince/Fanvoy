import { Children, type ReactNode } from 'react';
import { Text as NativeText, type TextProps, type TextStyle } from 'react-native';

import { fonts, type, useColors, type Colors, type TextVariant } from '@/theme';

/** Outfit covers Latin only. Anything else falls back to the system font so every glyph matches. */
const LATIN = /^[\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u20A0-\u20BF\u2122\u00D7]*$/;

function plainText(children: ReactNode): string {
  return Children.toArray(children).map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : '')).join('');
}

export type AppTextProps = TextProps & { variant?: TextVariant; color?: keyof Colors; align?: 'start' | 'center' };

export function Text({ variant = 'body', color = 'text', align, style, children, ...rest }: AppTextProps) {
  const colors = useColors();
  const { weight, ...size } = type[variant];
  const isTitle = variant === 'display' || variant === 'title' || variant === 'heading';
  const font: TextStyle = isTitle && LATIN.test(plainText(children))
    ? { fontFamily: variant === 'display' ? fonts.display : fonts.title }
    : { fontWeight: weight };
  return (
    <NativeText
      accessibilityRole={isTitle ? 'header' : undefined}
      {...rest}
      style={[size, font, { color: colors[color] }, align === 'center' && { textAlign: 'center' }, style]}>
      {children}
    </NativeText>
  );
}
