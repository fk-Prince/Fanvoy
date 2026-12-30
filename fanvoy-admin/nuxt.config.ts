import tailwindcss from '@tailwindcss/vite';

export default defineNuxtConfig({
  modules: ['@nuxt/eslint'],
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },
  telemetry: false,

  css: ['~/assets/css/main.css'],
  vite: {
    plugins: [tailwindcss()],
    // Browsers that know light-dark(): everything since May 2024.
    build: { cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'] },
  },
  // Styles come from files, so the Content-Security-Policy needs no exception for them.
  features: { inlineStyles: false },
  experimental: { appManifest: false },

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'robots', content: 'noindex, nofollow' },
        { name: 'color-scheme', content: 'light dark' },
      ],
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: 'any' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
    },
  },

  // Only the server knows these. Their values are in .env: see .env.example.
  runtimeConfig: {
    apiUrl: '',
    adminSiteKey: '',
    siteOrigin: '',
    trustedProxy: '',
    localOnly: '',
    longestBody: '',
  },

  // Also for the files in public/. The policy with the nonce is added in server/middleware/1.headers.ts.
  routeRules: {
    '/**': {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
        'Strict-Transport-Security': 'max-age=31536000',
      },
    },
  },

  typescript: {
    strict: true,
    tsConfig: { include: ['../test/unit/**/*'] },
    nodeTsConfig: { include: ['../fake/**/*', '../test/site/**/*', '../vitest.config.ts'] },
  },
  eslint: { config: { stylistic: false } },
});
