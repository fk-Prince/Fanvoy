import { defineHandler } from 'nuxt/server';

/** Hands the questions of the pages to the admin API: only those on the allow list, and only for someone logged in. */
export default defineHandler(async (event) => {
  const path = event.url.pathname.replace(/^\/api\/admin/, '');
  const method = event.req.method;
  const address = allowed(method, path, event.url.searchParams);
  if (!address) return refuse(404, 'not_found');

  const visitor = await readVisitor(event);
  if (!visitor) return refuse(401, 'not_signed_in');

  const body = isChange(method) ? await readJson(event) : undefined;
  const answer = await askApi(event, { method, path: address, body, token: visitor.token });
  if (answer?.status === 401) await forgetVisitor(event);
  return passOn(answer, (data) => withOwnPhoto(path, data));
});
