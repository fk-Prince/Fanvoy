import { randomBytes } from 'node:crypto';
import { defineHandler } from 'nuxt/server';

export default defineHandler((event) => {
  const nonce = randomBytes(18).toString('base64');
  event.context.nonce = nonce;
  const isData = /^\/(api\/|media\/|healthz$)/.test(event.url.pathname);
  event.res.headers.set('Content-Security-Policy', isData ? dataPolicy : pagePolicy(nonce, import.meta.dev));
  event.res.headers.set('Cache-Control', 'no-store');
});
