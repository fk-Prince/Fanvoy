/** Values from the environment can arrive as numbers, so they are made text here. */
export function settings() {
  const config = useRuntimeConfig();
  return {
    apiUrl: String(config.apiUrl).replace(/\/+$/, ''),
    siteKey: String(config.adminSiteKey ?? ''),
    siteOrigin: String(config.siteOrigin ?? '').replace(/\/+$/, ''),
    trustedProxy: String(config.trustedProxy ?? ''),
    longestBody: String(config.longestBody ?? ''),
  };
}
