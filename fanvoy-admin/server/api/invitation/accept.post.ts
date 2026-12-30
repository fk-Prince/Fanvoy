import { defineHandler } from 'nuxt/server';

export default defineHandler(async (event) => {
  const { code, name, password } = await readJson(event);
  if (!isInvitationCode(code)) return refuse(404, 'not_found');
  return signInWith(event, await askApi(event, { method: 'POST', path: `/invitations/${code}/accept`, body: { name, password } }));
});
