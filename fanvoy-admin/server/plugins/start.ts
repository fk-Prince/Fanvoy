import { defineNitroPlugin } from 'nitropack/runtime';

/** Better no website than one without its server, one whose cookies anybody can make, or one that sends passwords in the open. */
export default defineNitroPlugin(() => {
  const config = useRuntimeConfig(), { apiUrl, siteKey, siteOrigin, trustedProxy, longestBody } = settings();
  const wrong = import.meta.dev
    ? [URL.canParse(apiUrl) ? null : 'NUXT_API_URL is missing or not an address.', bodyLimitProblem(longestBody)].filter((one) => one !== null)
    : whatIsUnsafe({
        apiUrl, siteKey, siteOrigin, trustedProxy, longestBody,
        appSecret: String(config.appSecret ?? ''),
        localOnly: String(config.localOnly) === 'true',
        host: process.env.NITRO_HOST || process.env.HOST || '',
      });
  if (!wrong.length) return;
  console.error(['Fanvoy admin does not start. See .env.example.', ...wrong.map((one) => `- ${one}`)].join('\n'));
  process.exit(1);
});
