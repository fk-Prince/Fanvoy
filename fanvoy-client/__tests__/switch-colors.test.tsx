import { render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { SwitchRow } from '@/components/ui';
import { chooseTheme, palettes } from '@/theme';

/** WCAG contrast of two solid colors. */
const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

afterEach(() => {
  chooseTheme('system');
  jest.restoreAllMocks();
});

test.each(['light', 'dark'] as const)('switches stand out from the page on Android in the %s theme', async (theme) => {
  jest.replaceProperty(Platform, 'OS', 'android');
  chooseTheme(theme);
  for (const value of [true, false]) {
    const view = await render(<SwitchRow title="Messages" value={value} onChange={() => undefined} />);
    const thumb = String(screen.getByLabelText('Messages').props.thumbTintColor);
    expect(contrast(thumb, palettes[theme].background)).toBeGreaterThanOrEqual(3);
    await view.unmount();
  }
});
