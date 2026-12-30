import type { Pin } from '@/domain/models';

import assets from './assets.json';

export type MapPageOptions = {
  center: Pin; zoom: number; pin: Pin | null;
  /** Without it the map is a picture: it cannot be moved, zoomed or tapped. */
  interactive: boolean;
  dark: boolean;
  tilesUrl: string; creditUrl: string;
  colors: { background: string; text: string; outline: string };
  labels: { credit: string; zoomIn: string; zoomOut: string };
};

/** Safe inside a script tag, whatever the text contains. */
const literal = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');

/** Runs inside the page. Written as text because it never runs in the app itself. */
const SCRIPT = `
  var send = function (message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); };
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var on = options.interactive;
  var map = L.map('map', {
    zoomControl: false, dragging: on, touchZoom: on, doubleClickZoom: on, scrollWheelZoom: on, boxZoom: false, keyboard: false,
    fadeAnimation: !still, zoomAnimation: !still, markerZoomAnimation: !still, worldCopyJump: true,
  }).setView([options.center.latitude, options.center.longitude], options.zoom);
  map.attributionControl.setPrefix(false);
  if (on) L.control.zoom({ position: 'bottomright', zoomInTitle: options.labels.zoomIn, zoomOutTitle: options.labels.zoomOut }).addTo(map);

  var credit = document.createElement('a');
  credit.href = options.creditUrl;
  credit.textContent = options.labels.credit;
  var tiles = L.tileLayer(options.tilesUrl, { maxZoom: 19, attribution: credit.outerHTML });
  var loaded = false;
  // OpenStreetMap is free on condition that it is named. Its rules let the name leave after five seconds, or as soon as
  // someone uses the map, when it can still be found elsewhere: in Settings, under About.
  var hideCredit = function () { map.attributionControl.getContainer().classList.add('gone'); };
  tiles.on('tileload', function () {
    if (loaded) return;
    loaded = true;
    send({ type: 'loaded' });
    setTimeout(hideCredit, 5000);
  });
  map.on('click dragstart zoomstart', hideCredit);
  tiles.on('tileerror', function () { if (!loaded) send({ type: 'failed' }); });
  tiles.addTo(map);

  // A 32 pixel symbol at the bottom of a 48 pixel box, so it is small to look at and still easy to grab.
  // Its tip is at 50% of its width and 95.3% of its height.
  var icon = L.divIcon({ className: 'pin', html: options.symbol, iconSize: [48, 48], iconAnchor: [24, 46.5] });
  var marker = null;
  var tell = function (spot) {
    var at = spot.wrap();
    send({ type: 'pin', pin: { latitude: Number(at.lat.toFixed(6)), longitude: Number(at.lng.toFixed(6)) } });
  };
  var put = function (spot) {
    if (marker) { marker.setLatLng(spot); return; }
    marker = L.marker(spot, { icon: icon, draggable: on, interactive: on, keyboard: false, autoPan: true }).addTo(map);
    marker.on('dragend', function () { tell(marker.getLatLng()); });
  };
  if (on) map.on('click', function (event) { put(event.latlng); tell(event.latlng); });

  window.showPin = function (pin, zoom) {
    if (!pin) { if (marker) marker.remove(); marker = null; return; }
    put([pin.latitude, pin.longitude]);
    if (zoom) map.setView([pin.latitude, pin.longitude], zoom);
  };
  window.showPin(options.pin);
  new ResizeObserver(function () { map.invalidateSize(); }).observe(document.getElementById('map'));
`;

/**
 * A whole page with Leaflet inside, so nothing but the map pictures comes from the internet. Its content policy
 * blocks everything else.
 */
export function buildMapPage(options: MapPageOptions): string {
  const { colors, dark } = options;
  const pictures = /^https:\/\/[^/]+/.exec(options.tilesUrl)?.[0] ?? '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${pictures} data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>${assets.css}
html, body, #map { height: 100%; margin: 0; background: ${colors.background}; }
#map { font-family: system-ui, sans-serif; -webkit-tap-highlight-color: transparent; }
/* Softer than the original, so the pin stands out from the street names. */
.leaflet-tile-pane { filter: ${dark ? 'invert(1) hue-rotate(180deg) saturate(0.5) brightness(0.9) contrast(0.85)' : 'saturate(0.45) contrast(0.88) brightness(1.06)'}; }
.pin svg { position: absolute; left: 8px; bottom: 0; width: 32px; height: 32px; }
#map .leaflet-control-attribution { background: ${colors.background}; color: ${colors.text}; font-size: 11px; padding: 2px 6px; }
#map .leaflet-control-attribution { transition: opacity 0.3s, visibility 0.3s; }
#map .leaflet-control-attribution.gone { opacity: 0; visibility: hidden; }
#map .leaflet-control-attribution a { color: ${colors.text}; }
#map .leaflet-bar { border: 1px solid ${colors.outline}; border-radius: 12px; overflow: hidden; box-shadow: none; }
#map .leaflet-bar a { width: 48px; height: 48px; line-height: 48px; background: ${colors.background}; color: ${colors.text}; }
</style></head><body><div id="map"></div>
<script>${assets.js}</script>
<script>(function () { var options = ${literal({ ...options, symbol: dark ? assets.pin.dark : assets.pin.light })};${SCRIPT}})();</script>
</body></html>`;
}
