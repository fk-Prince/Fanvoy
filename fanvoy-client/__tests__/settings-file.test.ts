import { APP, required } from '@/config/app';

test('the settings come from the environment, and the example file is the demo with deletion off', () => {
  expect(APP).toMatchObject({ isDemo: true, accountDeletion: false });
  expect(APP.links.terms).toBe(process.env.EXPO_PUBLIC_TERMS_URL);
  expect(APP.map.tilesUrl).toContain('{z}/{x}/{y}');
});

test('a missing setting is named', () => {
  expect(required('EXPO_PUBLIC_X', ' https://example.com ')).toBe('https://example.com');
  for (const nothing of [undefined, '', '  ']) expect(() => required('EXPO_PUBLIC_X', nothing)).toThrow(/EXPO_PUBLIC_X is missing.*\.env\.example/);
});
