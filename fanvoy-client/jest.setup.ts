/* Native modules replaced with small in-memory versions, so tests check real behaviour of the app code. */

type MockListener = (event: { status: string }) => void;
type MockPlayer = {
  uri: string; status: string; released: boolean; playing: boolean; change: (status: string) => void; generateThumbnailsAsync: jest.Mock;
};

declare global {
  /**
   * What the device keeps. It lives outside the mocks, so `jest.resetModules()` acts like restarting the app: the code
   * starts fresh and the storage is still there. Each test file has its own.
   */
  var mockDevice: { plain: Map<string, string>; secure: Map<string, string>; lastId: number; toMap: jest.Mock; players: MockPlayer[]; videoStatus: string };
}
globalThis.mockDevice = { plain: new Map(), secure: new Map(), lastId: 0, toMap: jest.fn(), players: [], videoStatus: 'readyToPlay' };

jest.mock('react-native-reanimated', () => jest.requireActual<object>('./src/components/motion/testing'));

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = mockDevice.plain;
  const api = {
    getItem: jest.fn(async (key: string) => store.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    removeItem: jest.fn(async (key: string) => void store.delete(key)),
    clear: jest.fn(async () => store.clear()),
  };
  return { __esModule: true, default: api, ...api };
});

jest.mock('expo-secure-store', () => {
  const store = mockDevice.secure;
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// Resizing needs native code. The result is a new file, so tests can tell it from the original.
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: jest.fn((source: string | { uri: string }) => ({
      renderAsync: async () => ({
        width: 1024, height: 768,
        // A still picture of a video comes as an object instead of an address.
        saveAsync: async () => ({ uri: `${typeof source === 'string' ? source : source.uri}.small.jpg`, width: 1024, height: 768 }),
      }),
    })),
  },
}));

// Players keep what happened to them in `mockDevice.players`. Each is ready at once, unless a test says otherwise.
jest.mock('expo-video', () => {
  const { createElement, useEffect, useState } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const createVideoPlayer = jest.fn((uri: string) => {
    const listeners = new Set<MockListener>();
    const player = {
      uri, status: mockDevice.videoStatus, released: false, playing: false,
      play() { player.playing = true; },
      pause() { player.playing = false; },
      release() { player.released = true; player.playing = false; },
      addListener: (_name: string, listener: MockListener) => {
        listeners.add(listener);
        return { remove: () => void listeners.delete(listener) };
      },
      change(status: string) {
        player.status = status;
        listeners.forEach((listener) => listener({ status }));
      },
      generateThumbnailsAsync: jest.fn(async (_times: number, _options?: object) => [{ uri: `${uri}.still`, width: 720, height: 1280, release: jest.fn() }]),
    };
    mockDevice.players.push(player);
    return player;
  });
  return {
    createVideoPlayer,
    useVideoPlayer: (uri: string, setup?: (player: object) => void) => {
      const [player] = useState(() => {
        const created = createVideoPlayer(uri);
        setup?.(created);
        return created;
      });
      useEffect(() => () => player.release(), [player]);
      return player;
    },
    VideoView: ({ player: _player, ...props }: { player: object }) => createElement(View, props),
  };
});

jest.mock('expo-crypto', () => ({ randomUUID: () => `test-id-${++mockDevice.lastId}` }));

jest.mock('expo-network', () => ({ useNetworkState: () => ({ isConnected: true, isInternetReachable: true }) }));

jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'en', languageTag: 'en-GB', regionCode: 'GB', textDirection: 'ltr' }],
  getCalendars: () => [{ timeZone: 'Europe/London' }],
}));

// The page inside has its own test. Here only what the app tells it, and hears from it, matters.
jest.mock('react-native-webview', () => {
  const { createElement, useImperativeHandle } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const WebView = ({ ref, ...props }: { ref?: import('react').Ref<object> }) => {
    useImperativeHandle(ref, () => ({ injectJavaScript: mockDevice.toMap }));
    return createElement(View, props);
  };
  return { __esModule: true, default: WebView, WebView };
});

export {};
