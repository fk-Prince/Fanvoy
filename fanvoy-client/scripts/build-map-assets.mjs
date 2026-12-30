/* Packs Leaflet and the supplied pin into one JSON file, so the map page needs no download. Run after updating leaflet. */
import { readFileSync, writeFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const symbol = (name) => read(`fanvoy-logo/symbol/fanvoy-symbol-${name}.svg`).trim();
const assets = {
  js: read('node_modules/leaflet/dist/leaflet.js').replace(/\n\/\/# sourceMappingURL=.*\s*$/, ''),
  css: read('node_modules/leaflet/dist/leaflet.css'),
  pin: { light: symbol('dark'), dark: symbol('white') },
};
if (/<\/(script|style)/i.test(assets.js + assets.css)) throw new Error('Leaflet contains a closing tag and cannot be placed inside the page.');
writeFileSync(new URL('../src/components/map/assets.json', import.meta.url), `${JSON.stringify(assets)}\n`);
