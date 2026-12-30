export type Server = {
  /** Without a slash at the end. */
  apiUrl: string;
  /** Null when live updates are not set up. The app then asks again now and then. */
  live: { url: string; key: string } | null;
};
type Settings = { apiUrl?: string; liveUrl?: string; liveKey?: string };

/** Sign-in and chats travel over this connection, so plain text is only for a server on the developer's own network. */
function address(name: string, value: string, secure: 'https' | 'wss', plain: 'http' | 'ws', isDevelopment: boolean): string {
  const url = value.trim().replace(/\/+$/, '');
  const allowed = isDevelopment ? `(${secure}|${plain})` : secure;
  if (new RegExp(`^${allowed}://[^\\s/?#@]+(/[^\\s?#@]*)?$`, 'i').test(url)) return url;
  throw new Error(`${name} must be an address that starts with ${secure}://${isDevelopment ? ` or ${plain}://` : ''}`);
}

/** Null without an address: then the app runs on its sample data. A wrong address stops the app at once instead of failing quietly. */
export function readServer({ apiUrl, liveUrl, liveKey }: Settings, isDevelopment: boolean): Server | null {
  if (!apiUrl?.trim()) return null;
  return {
    apiUrl: address('EXPO_PUBLIC_API_URL', apiUrl, 'https', 'http', isDevelopment),
    live: liveUrl?.trim() && liveKey?.trim()
      ? { url: address('EXPO_PUBLIC_LIVE_URL', liveUrl, 'wss', 'ws', isDevelopment), key: liveKey.trim() }
      : null,
  };
}

// Written out in full: Expo only fills in names it can read as `process.env.EXPO_PUBLIC_…`. None of these is a secret.
export const SERVER = readServer({
  apiUrl: process.env.EXPO_PUBLIC_API_URL,
  liveUrl: process.env.EXPO_PUBLIC_LIVE_URL,
  liveKey: process.env.EXPO_PUBLIC_LIVE_KEY,
}, __DEV__);
