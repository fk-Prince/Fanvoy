/**
 * @jest-environment node
 */
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildMapPage } from '@/components/map/page';

const read = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');
const page = (more: Partial<Parameters<typeof buildMapPage>[0]> = {}) => buildMapPage({
  center: { latitude: 1, longitude: 2 }, zoom: 14, pin: null, interactive: true, dark: false,
  tilesUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', creditUrl: 'https://www.openstreetmap.org/copyright', colors: { background: '#fff', text: '#000', outline: '#888' },
  labels: { credit: 'Credit', zoomIn: 'In', zoomOut: 'Out' }, ...more,
});

test('uses the supplied symbol unchanged: plum on the light map, white on the dark one', () => {
  const assets = JSON.parse(read('src/components/map/assets.json')) as { pin: { light: string; dark: string } };
  expect(assets.pin.light).toBe(read('fanvoy-logo/symbol/fanvoy-symbol-dark.svg').trim());
  expect(assets.pin.dark).toBe(read('fanvoy-logo/symbol/fanvoy-symbol-white.svg').trim());
});

test('may load pictures from the map service only, and text cannot break out of the script', () => {
  expect(page()).toContain(`default-src 'none'; img-src https://tile.openstreetmap.org data:;`);
  const nasty = page({ labels: { credit: '</script><script>alert(1)</script>', zoomIn: '', zoomOut: '' } });
  expect(nasty.match(/<\/script>/g)).toHaveLength(2);
});
