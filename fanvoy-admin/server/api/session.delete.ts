import { defineHandler } from 'nuxt/server';

export default defineHandler(async (event) => {
  const visitor = await readVisitor(event);
  if (visitor) await askApi(event, { method: 'POST', path: '/sign-out', token: visitor.token });
  // Also when the server is away: this browser must be logged out.
  await forgetVisitor(event);
  return new Response(null, { status: 204 });
});
