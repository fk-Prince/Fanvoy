import info from './app.json';
import { SERVER } from './server';

/** Stops the app at once with the name of what is missing, instead of failing later on some screen. */
export function required(name: string, value: string | undefined): string {
  const text = value?.trim();
  if (!text) throw new Error(`${name} is missing. Copy it from .env.example to .env, then start again with "npx expo start -c".`);
  return text;
}

/**
 * Name and identifier live in app.json beside this file, which app.config.ts also reads, so a rename is one edit. The
 * identifier is a placeholder until the owner confirms it. Everything that can differ between computers or versions comes
 * from .env, which .env.example explains.
 */
export const APP = {
  ...info,
  // Written out in full: Expo only fills in names it can read as `process.env.EXPO_PUBLIC_…`.
  accountDeletion: process.env.EXPO_PUBLIC_ACCOUNT_DELETION?.trim() === 'true',
  links: {
    terms: required('EXPO_PUBLIC_TERMS_URL', process.env.EXPO_PUBLIC_TERMS_URL),
    privacy: required('EXPO_PUBLIC_PRIVACY_URL', process.env.EXPO_PUBLIC_PRIVACY_URL),
    support: required('EXPO_PUBLIC_SUPPORT_URL', process.env.EXPO_PUBLIC_SUPPORT_URL),
  },
  map: {
    client: required('EXPO_PUBLIC_MAP_CLIENT', process.env.EXPO_PUBLIC_MAP_CLIENT),
    tilesUrl: required('EXPO_PUBLIC_MAP_TILES_URL', process.env.EXPO_PUBLIC_MAP_TILES_URL),
    searchUrl: required('EXPO_PUBLIC_MAP_SEARCH_URL', process.env.EXPO_PUBLIC_MAP_SEARCH_URL),
    creditUrl: required('EXPO_PUBLIC_MAP_CREDIT_URL', process.env.EXPO_PUBLIC_MAP_CREDIT_URL),
  },
  /** True while the app runs on sample data. Everything made up must then be labeled. */
  isDemo: SERVER === null,
};
