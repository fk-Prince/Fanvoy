import { defineHandler } from 'nuxt/server';

/** Logging in. The token goes into the cookie, the browser only hears who is logged in. */
export default defineHandler(async (event) => {
  const { email, password } = await readJson(event);
  return signInWith(event, await askApi(event, { method: 'POST', path: '/sign-in', body: { email, password } }));
});
