/** @jest-environment node */
/// <reference types="node" />
import { readFileSync } from 'node:fs';

import type { ExpoConfig } from 'expo/config';

import { buildProblems, stageOf } from '../app.config';

const REAL = {
  EXPO_PUBLIC_API_URL: 'https://api.fanvoy.app',
  EXPO_PUBLIC_LIVE_URL: 'wss://live.fanvoy.app:443',
  EXPO_PUBLIC_LIVE_KEY: 'key',
  EXPO_PUBLIC_TERMS_URL: 'https://fanvoy.app/terms',
  EXPO_PUBLIC_PRIVACY_URL: 'https://fanvoy.app/privacy',
  EXPO_PUBLIC_SUPPORT_URL: 'mailto:help@fanvoy.app',
  EXPO_PUBLIC_MAP_CLIENT: 'Fanvoy/1.0 (help@fanvoy.app)',
  EXPO_PUBLIC_MAP_TILES_URL: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  EXPO_PUBLIC_MAP_SEARCH_URL: 'https://photon.komoot.io',
  EXPO_PUBLIC_MAP_CREDIT_URL: 'https://www.openstreetmap.org/copyright',
};
const store = (change: Record<string, string | undefined> = {}) => buildProblems({ EAS_BUILD_PROFILE: 'production', ...REAL, ...change });
/** The settings of .env.example, which jest.env.js loads: the demo. */
const example = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith('EXPO_PUBLIC_')));

test('a store build with real settings goes ahead', () => {
  expect(store()).toEqual([]);
  expect(store({ EXPO_PUBLIC_SUPPORT_URL: 'https://fanvoy.app/help' })).toEqual([]);
});

test.each([
  ['the demo', { EXPO_PUBLIC_API_URL: '' }, /API_URL is missing.*demo/],
  ['a server without https', { EXPO_PUBLIC_API_URL: 'http://api.fanvoy.app' }, /API_URL must be an https/],
  ['a server at home', { EXPO_PUBLIC_API_URL: 'https://192.168.1.20:8000' }, /API_URL is still/],
  ['no live address', { EXPO_PUBLIC_LIVE_URL: undefined }, /LIVE_URL is missing/],
  ['live updates without encryption', { EXPO_PUBLIC_LIVE_URL: 'ws://live.fanvoy.app' }, /LIVE_URL must be a wss/],
  ['no live key', { EXPO_PUBLIC_LIVE_KEY: ' ' }, /LIVE_KEY is missing/],
  ['example terms', { EXPO_PUBLIC_TERMS_URL: 'https://example.com/fanvoy/terms' }, /TERMS_URL is still/],
  ['example privacy page', { EXPO_PUBLIC_PRIVACY_URL: 'https://www.example.com/privacy' }, /PRIVACY_URL is still/],
  ['an example support address', { EXPO_PUBLIC_SUPPORT_URL: 'mailto:support@example.com' }, /SUPPORT_URL is still/],
  ['the test name for the maps', { EXPO_PUBLIC_MAP_CLIENT: 'ConcertTripDemo/1.0' }, /MAP_CLIENT is still/],
  ['no map', { EXPO_PUBLIC_MAP_TILES_URL: '' }, /MAP_TILES_URL is missing/],
])('a store build with %s stops, and says only that', (_what, change, problem) => {
  expect(store(change)).toEqual([expect.stringMatching(problem)]);
});

test('development and this computer accept everything, a preview may be the demo but never without encryption', () => {
  expect(buildProblems(example)).toEqual([]);
  expect(buildProblems({ EAS_BUILD_PROFILE: 'development', EXPO_PUBLIC_API_URL: 'http://192.168.1.20:8000' })).toEqual([]);
  expect(buildProblems({ EAS_BUILD_PROFILE: 'preview', ...example })).toEqual([]);
  expect(buildProblems({ EAS_BUILD_PROFILE: 'preview', ...example, EXPO_PUBLIC_API_URL: 'http://192.168.1.20:8000' })).toHaveLength(1);
  // These two stop the app at its start when they are missing.
  expect(buildProblems({ EAS_BUILD_PROFILE: 'preview', ...example, EXPO_PUBLIC_TERMS_URL: '', EXPO_PUBLIC_MAP_CLIENT: '' })).toHaveLength(2);
});

test('a build at Expo that does not say what it is counts as one for the stores', () => {
  expect(stageOf({})).toBeNull();
  expect(stageOf({ EAS_BUILD: 'true' })).toBe('production');
  expect(stageOf({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'preview' })).toBe('preview');
  expect(stageOf({ EAS_BUILD_PROFILE: 'something-new' })).toBe('production');
});

test('every build in eas.json takes its settings from Expo, and holds none itself', () => {
  const { build } = JSON.parse(readFileSync(`${__dirname}/../eas.json`, 'utf8')) as { build: Record<string, { environment: string; env?: object }> };
  expect(Object.keys(build)).toEqual(['development', 'preview', 'production']);
  for (const [name, profile] of Object.entries(build)) {
    expect(profile.environment).toBe(name);
    expect(profile.env).toBeUndefined();
  }
});

describe('the configuration itself', () => {
  const before = { ...process.env };
  afterEach(() => { process.env = { ...before }; });
  const load = (env: Record<string, string>): ExpoConfig => {
    process.env = { ...before, ...env };
    let config: ExpoConfig | undefined;
    jest.isolateModules(() => { config = jest.requireActual<{ default: ExpoConfig }>('../app.config').default; });
    if (!config) throw new Error('No configuration');
    return config;
  };

  test('stops a store build with the example settings', () => {
    expect(() => load({ EAS_BUILD_PROFILE: 'production' })).toThrow(/production build was stopped[\s\S]*API_URL[\s\S]*MAP_CLIENT/);
  });

  test('leaves out the permission to draw over other apps, except while developing', () => {
    const overlay = 'android.permission.SYSTEM_ALERT_WINDOW';
    expect(load({ EAS_BUILD_PROFILE: 'production', ...REAL }).android?.blockedPermissions).toContain(overlay);
    expect(load({}).android?.blockedPermissions).not.toContain(overlay);
  });
});
