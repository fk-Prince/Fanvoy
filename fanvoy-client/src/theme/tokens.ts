export const brand = { pink: '#FF5C9E', plum: '#2E0719', palePink: '#FFE0EC', white: '#FFFFFF' } as const;

const light = {
  background: brand.white,
  /** Quiet areas set apart by tone, never by shadow. */
  surface: '#FAF3F6',
  soft: brand.palePink,
  text: brand.plum,
  textMuted: '#6B4457',
  divider: '#EADBE2',
  /** 3:1 or more against the background, for field outlines. */
  outline: '#9A7386',
  accent: brand.pink,
  accentPressed: '#F0478B',
  onAccent: brand.plum,
  success: '#17653A',
  warning: '#7A4A00',
  error: '#B3142B',
  successSoft: '#E3F4E9',
  warningSoft: '#FFF1D6',
  errorSoft: '#FDE7E9',
};
export type Colors = Record<keyof typeof light, string>;

const dark: Colors = {
  background: '#1C040F',
  surface: brand.plum,
  soft: '#47142B',
  text: brand.white,
  textMuted: '#DDBECC',
  divider: '#4A1D31',
  outline: '#A98396',
  accent: brand.pink,
  accentPressed: '#FF7DB2',
  onAccent: brand.plum,
  success: '#86E0AC',
  warning: '#FFCB78',
  error: '#FFA3AC',
  successSoft: '#12351F',
  warningSoft: '#402A05',
  errorSoft: '#4D101B',
};
export const palettes = { light, dark };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, screen: 20, xl: 24, xxl: 32, section: 40, xxxl: 48 } as const;
export const radius = { field: 12, card: 16, button: 16, tag: 999 } as const;
export const touch = 48;

export const fonts = { display: 'Outfit_800ExtraBold', title: 'Outfit_600SemiBold' } as const;

/** Text variants. Sizes grow with the system text size setting. */
export const type = {
  display: { fontSize: 32, lineHeight: 36, weight: '800' },
  title: { fontSize: 22, lineHeight: 28, weight: '600' },
  heading: { fontSize: 18, lineHeight: 24, weight: '600' },
  body: { fontSize: 16, lineHeight: 24, weight: '400' },
  strong: { fontSize: 16, lineHeight: 24, weight: '600' },
  small: { fontSize: 14, lineHeight: 20, weight: '400' },
  label: { fontSize: 13, lineHeight: 18, weight: '500' },
} as const;
export type TextVariant = keyof typeof type;

