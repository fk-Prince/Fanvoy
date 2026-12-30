import { defineHandler } from 'nuxt/server';

/** The code comes in the body, never in the address, so that it is not in any log of this website. */
export default defineHandler(async (event) => {
  const { code } = await readJson(event);
  if (!isInvitationCode(code)) return refuse(404, 'not_found');
  return passOn(await askApi(event, { path: `/invitations/${code}` }));
});
