import { defineHandler } from 'nuxt/server';
import type { Me } from '#shared/types/admin-api';

declare module 'nuxt/server' {
  interface RequestEventContext {
    /** Who asks for a page. Read by app/middleware/auth.global.ts while the page is made. */
    admin?: Me | null;
    nonce?: string;
  }
}

export default defineHandler(async (event) => {
  if (/^\/(api\/|media\/|_nuxt\/|healthz$)/.test(event.url.pathname)) return;
  event.context.admin = (await readVisitor(event))?.admin ?? null;
});
