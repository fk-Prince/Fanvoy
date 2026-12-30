import { defineHandler } from 'nuxt/server';

const reported = /^\/media\/report\/([A-Za-z0-9_-]{1,100})(\/still)?$/;
const profile = /^\/media\/photo(\/people\/[A-Za-z0-9_-]{1,100}|\/reports\/(?:user|group|message|concert|app)\/[A-Za-z0-9_-]{1,100})$/;

/**
 * Pictures and videos, only for someone logged in.
 *   /media/report/{reportId} and /media/report/{reportId}/still: what somebody reported
 *   /media/photo/people/{id} and /media/photo/reports/{type}/{id}: the profile photo on that page
 */
export default defineHandler(async (event) => {
  const file = reported.exec(event.url.pathname);
  const photoOf = profile.exec(event.url.pathname)?.[1];
  if (!file && !photoOf) return refuse(404, 'not_found');

  const visitor = await readVisitor(event);
  if (!visitor) return refuse(401, 'not_signed_in');

  if (file) {
    const answer = await askApi(event, { path: `/report-media/${file[1]}${file[2] ?? ''}`, token: visitor.token, headers: askedPart(event) });
    const elsewhere = answer && redirectOf(answer);
    return showMedia(elsewhere ? await fetchPlain(event, elsewhere, 0) : answer);
  }

  const page = await askApi(event, { path: photoOf!, token: visitor.token });
  const { photo } = page?.ok ? ((await page.json()) as { photo?: string | null }) : {};
  return photo ? showMedia(await fetchPlain(event, photo)) : refuse(404, 'not_found');
});
