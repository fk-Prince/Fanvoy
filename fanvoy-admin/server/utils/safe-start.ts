import { readProxies } from './proxy';

export interface StartValues {
  apiUrl: string;
  appSecret: string;
  siteKey: string;
  siteOrigin: string;
  trustedProxy: string;
  longestBody: string;
  /** Only this computer can open the website. */
  localOnly: boolean;
  /** Where the website listens. */
  host: string;
}

const LONG_ENOUGH = 32;
const isThisComputer = (host: string) => /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/i.test(host);

/** Without a number there would be no limit at all, so this counts during development too. */
export const bodyLimitProblem = (value: string): string | null =>
  /^\d{4,7}$/.test(value) && Number(value) >= 5000 ? null : 'NUXT_LONGEST_BODY must be a number of bytes from 5000 to 9999999, such as 20000.';

/** Everything that is wrong with the settings, in words for the person who starts the website. Never says what a value is. */
export function whatIsUnsafe(v: StartValues): string[] {
  const wrong: string[] = [];
  const api = URL.canParse(v.apiUrl) ? new URL(v.apiUrl) : null;
  if (!api || !['http:', 'https:'].includes(api.protocol)) wrong.push('NUXT_API_URL is missing or not an address.');
  if (v.appSecret.length < LONG_ENOUGH) wrong.push(`NUXT_APP_SECRET is missing or shorter than ${LONG_ENOUGH} characters.`);
  if (!readProxies(v.trustedProxy)) wrong.push('NUXT_TRUSTED_PROXY must hold addresses such as 10.0.0.5 or ranges such as 172.18.0.0/16, with commas between them.');
  const limit = bodyLimitProblem(v.longestBody);
  if (limit) wrong.push(limit);

  if (v.localOnly) {
    if (!isThisComputer(v.host)) wrong.push('NUXT_LOCAL_ONLY=true only goes with HOST=127.0.0.1, as scripts\\start.cmd sets it. On the internet it must be false.');
    return wrong;
  }

  const origin = URL.canParse(v.siteOrigin) ? new URL(v.siteOrigin) : null;
  if (!origin || origin.protocol !== 'https:') wrong.push('NUXT_SITE_ORIGIN is missing or does not start with https://.');
  else if (origin.origin !== v.siteOrigin) wrong.push('NUXT_SITE_ORIGIN must be only the address, in small letters and without a path, such as https://admin.example.com.');
  if (v.siteKey.length < LONG_ENOUGH) wrong.push(`NUXT_ADMIN_SITE_KEY is missing or shorter than ${LONG_ENOUGH} characters. Without it one stranger can keep every admin from logging in.`);
  if (api?.protocol === 'http:' && !isThisComputer(api.hostname)) wrong.push('NUXT_API_URL must start with https:// when the Fanvoy server is on another computer: passwords go there.');
  return wrong;
}
