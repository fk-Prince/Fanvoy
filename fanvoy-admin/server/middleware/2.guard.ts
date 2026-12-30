import { defineHandler } from 'nuxt/server';

export default defineHandler((event) => {
  if (isChange(event.req.method) && !isFromOwnPage(event.req.headers, settings().siteOrigin)) return refuse(403, 'not_allowed');
});
