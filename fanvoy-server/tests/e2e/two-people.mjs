// Real phones against a really running server: node tests/e2e/two-people.mjs
// Needs PostgreSQL with a database called fanvoy_test_e2e, which is emptied every time. Uses ports 8003 and 8093.
import { randomUUID } from 'node:crypto';
import { Phone, answers } from './phone.mjs';
import { database, letterFor, output, sleep, start, stop } from './server.mjs';

const LONGEST_RUN = 300_000;
const NOWHERE = '00000000-0000-4000-8000-000000000000';
const STATUS = {
  not_signed_in: 401, not_allowed: 403, profile_required: 403, not_found: 404, invalid: 422, underage: 422, code_wrong: 422, code_expired: 422,
  credentials_wrong: 422, password_weak: 422, no_account: 404, too_many_attempts: 429,
};
const PUBLIC_USER = ['id', 'displayName', 'photoUri', 'homeCity', 'homeCountry', 'languages', 'bio', 'style', 'verification', 'favoriteArtistNames'];

// ---------- Checking ----------

const failures = [];
class CannotGoOn extends Error {}

function fail(what, answer, expected) {
  failures.push([
    what,
    answer && `    request:  ${answer.who} ${answer.method} ${answer.path}${answer.sent === undefined ? '' : ` ${JSON.stringify(answer.sent)}`}`,
    answer && `    answer:   ${answer.status} ${answer.text.slice(0, 1500) || '(empty)'}`,
    expected && `    expected: ${expected}`,
  ].filter(Boolean).join('\n'));
}

function check(condition, what, answer, expected) {
  if (!condition) fail(what, answer, expected);
}

/** The body of an answer that the rest of the story needs. */
function good(answer, status = 200) {
  if (answer.status !== status) {
    fail('A request that should work did not.', answer, String(status));
    throw new CannotGoOn();
  }
  return answer.json;
}

function refused(answer, code) {
  const status = STATUS[code] ?? 409;
  const exact = answer.status === status && answer.text === JSON.stringify({ error: { code } });
  check(exact, 'Something that must be refused was not, or in another way.', answer, `${status} {"error":{"code":"${code}"}}`);
}

async function heard(phone, topic, work) {
  const [did, result] = await phone.hears(topic, work);
  check(did, `${phone.name}'s phone got no live \`changed\` event with "${topic}".`, result?.method ? result : undefined);
  return result;
}

async function step(title, work) {
  const [before, from] = [failures.length, Date.now()];
  let stopped = null;
  try {
    await work();
  } catch (error) {
    stopped = error;
    if (!(error instanceof CannotGoOn)) failures.push(`The check itself stopped: ${error.stack}`);
  }
  const mine = failures.slice(before);
  console.log(`${mine.length ? 'FAILED' : 'passed'}  ${title}  (${((Date.now() - from) / 1000).toFixed(1)} s)`);
  mine.forEach((f) => console.log(`  - ${f}`));
  if (stopped) throw new CannotGoOn();
}

// ---------- People ----------

const day = (inDays, years = 0) => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + inDays);
  return date.toISOString().slice(0, 10);
};
const anna = new Phone('Anna', { email: 'anna.e2e@example.com', birthDate: '1994-03-17', gender: 'woman' });
const ben = new Phone('Ben', { email: 'ben.e2e@example.com', birthDate: '1991-08-05', gender: 'man' });
const cara = new Phone('Cara', { email: 'cara.e2e@example.com', birthDate: '1996-11-23', gender: 'nonbinary' });
const dana = new Phone('Dana', { email: 'dana.e2e@example.com', birthDate: '1989-02-09', gender: 'woman' });
// Says to be 17 first and older right after.
const kid = new Phone('Kim', { email: 'kim.e2e@example.com', birthDate: '1998-06-12', gender: null });
const guest = new Phone('Guest');
const people = [anna, ben, cara, dana];
const codes = [];
const asked = new Map();
for (const person of [...people, kid]) person.password = `${person.name} likes loud trains`;
const passwords = [...people, kid].map((p) => p.password);

const profileOf = (person, artistIds = []) => ({
  displayName: person.name, birthDate: person.birthDate, homeCity: 'Porto', homeCountry: 'PT', languages: ['en', 'pt'], bio: `Hi, I am ${person.name}.`,
  style: 'front', favoriteArtistIds: artistIds, gender: person.gender,
});

async function signUp(person) {
  const { challenge } = good(await person.askCode());
  asked.set(person, Date.now());
  check(/^[0-9a-f]{64}$/.test(challenge), 'Asking for a code gives a challenge.', answers.at(-1));
  const code = await person.readCode();
  codes.push(code, challenge);
  if (person === anna) {
    refused(await person.signUp(code === '123456' ? '654321' : '123456'), 'code_wrong');
    refused(await person.signUp(code, 'f'.repeat(64)), 'code_expired');
    // Neither uses up the code.
    refused(await person.withCode('/auth/sign-up', 'password123', code, challenge), 'password_weak');
  }
  const { token, session } = good(await person.signUp(code));
  Object.assign(person, { token, id: session.userId });
  check(session.method === 'password' && session.hasProfile === false, 'A new person has no profile yet.', answers.at(-1));
}

// ---------- The story ----------

const texts = { anna: 'Shall we meet before the doors open? e2e-anna', ben: 'Yes, I will bring snacks. e2e-ben', later: 'Still coming? e2e-later' };
const point = { place: 'Blue kiosk e2e-place', at: new Date(Date.now() + 5 * 864e5).toISOString(), note: 'Look for the red scarf e2e-note', pin: { latitude: 51.5007, longitude: -0.1246 } };
let concert, group, membershipId, added;

const plan = () => ({
  ticketStatus: 'have', ticketSection: 'Floor', originCity: 'Porto', originCountry: 'PT', arrivalDate: concert.startsAt.slice(0, 10),
  departureDate: new Date(Date.parse(concert.startsAt) + 864e5).toISOString().slice(0, 10), budget: { minor: 30_000, currency: 'EUR' },
  needs: ['company', 'room'], room: { type: 'own_bed', gender: 'any' }, ageRange: { min: 18, max: 99 },
});
const suggested = (answer) => good(answer).map((s) => s.group.id);

async function signingIn() {
  check(good(await guest.get('/auth/methods')).methods.join() === 'password', 'Only the password is a way to sign in here.', answers.at(-1));
  const nobody = { email: 'nobody.e2e@example.com', challenge: '0'.repeat(64), code: '123456', password: 'nobody has this one', deviceName: 'x' };
  refused(await guest.post('/auth/sign-in', { ...nobody, method: 'email' }), 'method_unavailable');
  refused(await guest.post('/auth/sign-up', nobody), 'code_expired');
  refused(await guest.post('/auth/password/reset', nobody), 'code_expired');
  for (const person of [...people, kid]) await signUp(person);
  refused(await anna.get('/trips'), 'profile_required');

  const artistIds = good(await guest.get('/artists')).slice(0, 3).map((a) => a.id);
  const mine = good(await anna.put('/profile', profileOf(anna, artistIds)));
  check(mine.id === anna.id && mine.birthDate === anna.birthDate && mine.gender === 'woman', 'Anna gets her own profile back.', answers.at(-1));

  refused(await kid.put('/profile', { ...profileOf(kid, artistIds), birthDate: day(1, 18) }), 'underage');
  check(good(await kid.get('/profile')) === null, 'After "underage" there is no profile.', answers.at(-1), 'null');
  const stored = database('stored', kid.email);
  const extra = stored.filter((c) => ['display_name', 'birth_date', 'home_city', 'home_country', 'gender', 'profile_completed_at', 'style'].includes(c));
  check(stored.length > 0 && extra.length === 0, `After "underage" these columns were stored: ${extra.join(', ') || '(person not found)'}`);
  refused(await kid.put('/profile', profileOf(kid, artistIds)), 'underage'); // Another date does not help the same day.
  good(await ben.put('/profile', profileOf(ben, artistIds)));
  good(await cara.put('/profile', profileOf(cara)));
  good(await dana.put('/profile', profileOf(dana)));
  check(good(await ben.get('/auth/session')).hasProfile === true, 'The session knows the new profile.', answers.at(-1));

  const seen = good(await ben.get(`/users/${anna.id}`));
  check(Object.keys(seen).sort().join() === [...PUBLIC_USER].sort().join(), 'Ben sees exactly the public fields of Anna.', answers.at(-1), PUBLIC_USER.join(', '));
}

async function passwordsAtTheDoor() {
  const { hasPassword } = good(await dana.get('/auth/session'));
  check(hasPassword === true, 'The session knows that there is a password.', answers.at(-1));

  // Log out, and in again with the password.
  const before = dana.token;
  good(await dana.post('/auth/sign-out'), 204);
  refused(await dana.get('/profile'), 'not_signed_in');
  dana.token = undefined;
  const wrong = await dana.signIn('not the right one');
  refused(wrong, 'credentials_wrong');
  const unknown = await dana.post('/auth/sign-in', { method: 'password', email: 'nobody.e2e@example.com', password: 'not the right one' });
  check(unknown.status === wrong.status && unknown.text === wrong.text, 'An unknown address looks exactly like a wrong password.', unknown, wrong.text);
  const { token, session } = good(await dana.signIn());
  check(token !== before && session.userId === dana.id && session.hasProfile, 'Dana is back in the same account.', answers.at(-1));
  await letterFor(dana.email, /Dana's phone/);

  // Another phone is signed in when Dana forgets the password.
  const second = new Phone("Dana's old phone", { email: dana.email, id: dana.id, token: good(await dana.signIn()).token });
  await letterFor(dana.email, /Dana's phone/);
  good(await second.get('/auth/session'));
  dana.token = undefined;
  await sleep(Math.max(0, asked.get(dana) + 61_000 - Date.now())); // One code a minute.
  codes.push(good(await dana.askCode()).challenge, await dana.readCode());
  const forgotten = dana.password;
  dana.password = 'Dana prefers quiet boats';
  passwords.push(dana.password);
  const reset = good(await dana.resetPassword(dana.password, codes.at(-1)));
  dana.token = reset.token;
  check(reset.session.userId === dana.id && reset.session.method === 'password', 'The code and a new password sign Dana in.', answers.at(-1));
  await letterFor(dana.email, /password of your Fanvoy account was set or changed/);
  refused(await second.get('/auth/session'), 'not_signed_in');
  refused(await second.signIn(forgotten), 'credentials_wrong');
  check(good(await dana.get('/auth/sessions')).length === 1, 'Only this phone is signed in.', answers.at(-1));

  // Changing it in the settings.
  const next = 'Dana found a third one';
  passwords.push(next);
  second.token = good(await second.signIn(dana.password)).token;
  refused(await dana.put('/auth/password', { currentPassword: forgotten, newPassword: next }), 'credentials_wrong');
  good(await dana.put('/auth/password', { currentPassword: dana.password, newPassword: next }), 204);
  dana.password = next;
  refused(await second.get('/auth/session'), 'not_signed_in');
  good(await dana.get('/auth/session'));
}

async function listening() {
  refused(await guest.post('/broadcasting/auth', { socket_id: '1.1', channel_name: `private-user.${anna.id}` }), 'not_signed_in');
  for (const person of people) {
    await person.connect();
    const channel = `private-user.${person.id}`;
    const frame = await person.subscribe(channel, good(await person.authorize(channel)).auth);
    check(frame.event === 'pusher_internal:subscription_succeeded', `${person.name} cannot listen to their own channel: ${JSON.stringify(frame)}`);
  }
  const hers = `private-user.${anna.id}`;
  refused(await cara.authorize(hers), 'not_allowed');
  const own = good(await cara.authorize(`private-user.${cara.id}`)).auth;
  for (const auth of [own, undefined]) {
    const frame = await cara.subscribe(hers, auth);
    check(frame.event !== 'pusher_internal:subscription_succeeded', "Cara could listen to Anna's channel without permission for it.");
  }
}

async function joining() {
  const list = good(await guest.get('/concerts'));
  concert = list.find((c) => c.status === 'scheduled' && c.joinable.ok && !c.unchecked);
  check(list.every((c) => c.addedByMe === null), 'For a guest `addedByMe` is null.', answers.at(-1));
  const at = `/concerts/${concert.id}`;
  refused(await ben.get(`${at}/suggestions`), 'plan_required');
  refused(await anna.post(`${at}/groups`, { name: 'Front row', maximumMembers: 4 }), 'plan_required');
  refused(await anna.put(`${at}/plan`, { ...plan(), departureDate: '2020-01-01' }), 'invalid');
  good(await anna.put(`${at}/plan`, plan()));
  good(await ben.put(`${at}/plan`, plan()));
  refused(await anna.post(`${at}/groups`, { name: 'Front row', maximumMembers: 7 }), 'invalid');
  group = good(await anna.post(`${at}/groups`, { name: 'Front row', maximumMembers: 4 }));
  check(group.viewer.kind === 'organizer' && group.members.length === 1 && group.status === 'forming', 'Anna runs a new group.', answers.at(-1));
  refused(await anna.post(`${at}/groups`, { name: 'Another', maximumMembers: 4 }), 'already_in_group');
  good(await anna.put(`/groups/${group.id}/meeting-point`, point));

  const suggestion = good(await ben.get(`${at}/suggestions`)).find((s) => s.group.id === group.id);
  check(suggestion && suggestion.isClose && suggestion.reasons.length > 0, "Ben sees Anna's group as a close match with reasons.", answers.at(-1));
  check(suggestion?.group.meetingPoint === null, 'A suggestion never shows the meeting point.', answers.at(-1));

  const asked = good(await heard(anna, 'groups', () => ben.post(`/groups/${group.id}/request`, { note: 'I know the band well' })));
  check(asked.viewer.kind === 'requested' && asked.meetingPoint === null && asked.requests.length === 0, 'Someone who asked sees no more than before.', answers.at(-1));
  refused(await ben.post(`/groups/${group.id}/request`, { note: '' }), 'already_requested');
  refused(await ben.get(`/groups/${group.id}/messages`), 'not_allowed');

  const { requests } = good(await anna.get(`/groups/${group.id}`));
  check(requests.length === 1 && requests[0].user.id === ben.id && requests[0].note === 'I know the band well', "Anna sees Ben's request.", answers.at(-1));
  membershipId = requests[0].membershipId;
  for (const other of [ben, cara]) refused(await other.post(`/groups/${group.id}/requests/${membershipId}`, { accept: true }), 'not_allowed');
  const joined = good(await heard(ben, 'groups', () => anna.post(`/groups/${group.id}/requests/${membershipId}`, { accept: true })));
  check(joined.members.map((m) => m.id).join() === `${anna.id},${ben.id}` && joined.requests.length === 0, 'Both are members now.', answers.at(-1));
  check(good(await ben.get(`/groups/${group.id}`)).viewer.kind === 'member', 'Ben is a member.', answers.at(-1));
  check(good(await ben.get('/trips'))[0]?.group?.id === group.id, "The group is in Ben's trips.", answers.at(-1));
}

async function chatting() {
  const at = `/groups/${group.id}`;
  const [first, second] = [randomUUID(), randomUUID()];
  const caraHeard = cara.events.length;
  const sent = good(await heard(ben, 'chat', () => anna.post(`${at}/messages`, { clientId: first, text: texts.anna })));
  check(sent.id === first && sent.isMine === true, 'A message keeps the id the phone gave it.', answers.at(-1));
  const chat = good(await ben.get('/chats')).find((c) => c.groupId === group.id);
  check(chat?.unreadCount === 1 && chat.lastMessage?.id === first && chat.lastMessage.isMine === false, 'Ben has one unread message.', answers.at(-1));
  good(await ben.post(`${at}/read`), 204);
  check(good(await ben.get('/chats'))[0].unreadCount === 0, 'After reading nothing is unread.', answers.at(-1));
  good(await heard(anna, 'chat', () => ben.post(`${at}/messages`, { clientId: second, text: texts.ben })));

  const again = good(await anna.post(`${at}/messages`, { clientId: first, text: 'Another text' }));
  check(again.id === first && again.text === texts.anna, 'The same clientId again gives the stored message.', answers.at(-1));
  refused(await ben.post(`${at}/messages`, { clientId: first, text: 'Mine now' }), 'invalid');
  refused(await ben.post(`${at}/messages`, { clientId: randomUUID(), text: '   ' }), 'invalid');
  for (const person of [anna, ben]) {
    const ids = good(await person.get(`${at}/messages`)).map((m) => m.id);
    check(ids.join() === `${first},${second}`, 'Both read the same two messages, oldest first.', answers.at(-1));
  }

  good(await heard(ben, 'groups', () => anna.put(`${at}/meeting-point`, point)));
  for (const person of [anna, ben]) {
    const shown = good(await person.get(at)).meetingPoint;
    check(shown?.place === point.place && shown.at === point.at && shown.pin?.latitude === point.pin.latitude && shown.pin.longitude === point.pin.longitude,
      'Members see the meeting point with its pin.', answers.at(-1), JSON.stringify(point));
  }
  refused(await ben.put(`${at}/meeting-point`, { ...point, pin: { latitude: 91, longitude: 0 } }), 'invalid');
  await sleep(200);
  check(cara.events.length === caraHeard, `Cara's phone heard about a group they are not in: ${JSON.stringify(cara.events.slice(caraHeard))}`);
}

async function strangers() {
  const at = `/groups/${group.id}`;
  const forMembers = [
    ['GET', `${at}/messages`], ['POST', `${at}/messages`, { clientId: randomUUID(), text: 'Hello?' }], ['POST', `${at}/read`],
    ['PUT', `${at}/meeting-point`, point], ['DELETE', `${at}/meeting-point`],
  ];
  const forOrganizers = [
    ['PUT', at, { name: 'Mine', maximumMembers: 5 }], ['DELETE', `${at}/members/${anna.id}`], ['POST', `${at}/requests/${membershipId}`, { accept: false }],
  ];
  for (const request of [...forMembers, ...forOrganizers, ['POST', `${at}/organizer`, { userId: cara.id }], ['POST', `${at}/leave`]]) {
    refused(await cara.call(...request), 'not_allowed');
  }
  for (const request of [...forOrganizers, ['POST', `${at}/organizer`, { userId: ben.id }]]) refused(await ben.call(...request), 'not_allowed');
  const seen = good(await cara.get(at));
  check(seen.meetingPoint === null && seen.requests.length === 0 && seen.viewer.kind === 'none', 'Cara sees the group without its private parts.', answers.at(-1));
  check(good(await cara.get(`/concerts/${concert.id}/plan`)) === null, "Cara gets only their own plan, never somebody else's.", answers.at(-1), 'null');
  check(good(await cara.get('/trips')).length === 0 && good(await cara.get('/chats')).length === 0, 'Cara has no trips and no chats.', answers.at(-1));

  for (const request of [
    ...forMembers, ...forOrganizers, ['GET', at], ['GET', '/chats'], ['GET', '/trips'], ['GET', '/profile'], ['GET', '/blocks'], ['GET', '/settings'],
    ['GET', `/users/${anna.id}`], ['GET', `/concerts/${concert.id}/plan`], ['PUT', `/concerts/${concert.id}/plan`, plan()],
    ['GET', `/concerts/${concert.id}/suggestions`], ['POST', `${at}/request`, { note: '' }], ['PUT', `/blocks/${anna.id}`],
    ['POST', '/reports', { targetType: 'app', targetId: '', reason: 'other', details: '' }], ['POST', '/concerts', show(9)], ['DELETE', '/auth/account'],
  ]) refused(await guest.call(...request), 'not_signed_in');
  const after = good(await anna.get(at));
  check(after.name === 'Front row' && after.members.length === 2 && after.meetingPoint !== null, 'All of that changed nothing.', answers.at(-1));
}

const show = (number) => ({
  artist: `The Paper Lighthouse ${number}`, venue: 'Harbor Hall', city: 'Lisbon', country: 'PT', pin: { latitude: 38.7223, longitude: -9.1393 },
  date: day(60 + number), time: { hour: 20, minute: 0 }, officialUrl: `https://example.com/e2e-${number}`,
});

async function addingConcerts() {
  const first = good(await cara.post('/concerts', show(1)));
  added = first.concert;
  const clock = new Date(added.startsAt).toLocaleString('sv', { timeZone: 'Europe/Lisbon' });
  check(first.isNew && added.unchecked && added.addedByMe === 'editable' && added.venue.timeZone === 'Europe/Lisbon' && clock === `${show(1).date} 20:00:00`,
    'The new concert is unchecked, editable for Cara and at 20:00 on the clock in Lisbon.', answers.at(-1));
  refused(await cara.post('/concerts', { ...show(2), officialUrl: 'http://example.com' }), 'invalid');
  const same = { ...show(1), artist: 'the paper LIGHTHOUSE 1', venue: 'Other name', pin: { latitude: 38.73, longitude: -9.14 } };
  const known = good(await ben.post('/concerts', same));
  check(known.isNew === false && known.concert.id === added.id && known.concert.addedByMe === null, 'The same show from Ben gives the existing one.', answers.at(-1));
  refused(await ben.put(`/concerts/${added.id}`, show(1)), 'not_allowed');
  good(await cara.post('/concerts', show(2)));
  good(await cara.post('/concerts', show(3)));
  refused(await cara.post('/concerts', show(4)), 'too_many_concerts');
  check(good(await cara.post('/concerts', show(1))).isNew === false, 'A duplicate is still answered when the day is used up.', answers.at(-1));
  good(await dana.put(`/concerts/${added.id}/plan`, plan()));
}

async function reportingConcerts() {
  const report = (person) => person.post('/reports', { targetType: 'concert', targetId: added.id, reason: 'fake', details: '' });
  const isListed = async () => good(await guest.get('/concerts?query=lighthouse')).some((c) => c.id === added.id);
  // The one who added it and a second report by the same person do not count.
  for (const person of [cara, anna, anna, ben]) good(await report(person), 204);
  check(good(await guest.get(`/concerts/${added.id}`)).joinable.ok && await isListed(), 'Two people are not enough to close a concert.', answers.at(-1));
  good(await heard(dana, 'concerts', () => report(dana)), 204);
  const { joinable } = good(await guest.get(`/concerts/${added.id}`));
  check(joinable.ok === false && joinable.reason === 'checking', 'After three people nobody can join.', answers.at(-1), 'joinable {"ok":false,"reason":"checking"}');
  check(!await isListed(), 'After three people it is gone from the list.', answers.at(-1));
  refused(await ben.put(`/concerts/${added.id}/plan`, plan()), 'concert_closed');
  refused(await dana.post(`/concerts/${added.id}/groups`, { name: 'Now', maximumMembers: 3 }), 'concert_closed');
}

async function blocking() {
  const [at, concertAt] = [`/groups/${group.id}`, `/concerts/${concert.id}`];
  const unknown = await ben.get(`/groups/${NOWHERE}`);
  good(await heard(anna, 'groups', () => ben.put(`/blocks/${anna.id}`)), 204);

  // Ben blocks, and Anna runs the group: Ben is the one who leaves, Anna keeps it.
  const kept = good(await anna.get(at));
  check(kept.members.map((m) => m.id).join() === anna.id && kept.viewer.kind === 'organizer' && kept.meetingPoint !== null, 'Anna keeps the group, without Ben.', answers.at(-1));
  for (const answer of [await ben.get(at), await ben.get(`${at}/messages`), await ben.get(`/users/${anna.id}`), await ben.post(`${at}/request`, { note: '' }),
    await ben.post(`${at}/messages`, { clientId: randomUUID(), text: 'Hello?' }), await anna.get(`/users/${ben.id}`)]) {
    refused(answer, 'not_found');
    check(answer.text === unknown.text, 'A blocked person looks exactly like one that does not exist.', answer, unknown.text);
  }
  check(!suggested(await ben.get(`${concertAt}/suggestions`)).includes(group.id), "Anna's group is gone from Ben's suggestions.", answers.at(-1));
  check(good(await ben.get('/chats')).length === 0, 'The chat is gone for Ben.', answers.at(-1));
  check(good(await ben.get('/trips')).every((t) => t.group === null), "The group is gone from Ben's trips.", answers.at(-1));
  const left = good(await anna.get(`${at}/messages`));
  check(left.length === 1 && left[0].sender.id === anna.id, "Ben's messages are gone for Anna.", answers.at(-1));
  const [preview] = good(await anna.get('/chats'));
  check(preview.lastMessage?.sender.id === anna.id && preview.unreadCount === 0, "The chat list no longer shows Ben's message.", answers.at(-1));

  const his = good(await ben.post(`${concertAt}/groups`, { name: 'A fresh start', maximumMembers: 3 }));
  check(!suggested(await anna.get(`${concertAt}/suggestions`)).includes(his.id), "Ben's new group is not suggested to Anna.", answers.at(-1));
  refused(await anna.get(`/groups/${his.id}`), 'not_found');
  refused(await anna.post(`/groups/${his.id}/request`, { note: '' }), 'not_found');
  check(good(await ben.get('/blocks')).map((p) => p.id).join() === anna.id, 'Ben sees whom they blocked.', answers.at(-1));
  check(good(await anna.get('/blocks')).length === 0, 'Anna is not told about the block.', answers.at(-1), '[]');
  const [stillHears, message] = await ben.hears('chat', () => anna.post(`${at}/messages`, { clientId: randomUUID(), text: texts.later }), 700);
  good(message);
  check(!stillHears, "Ben's phone still hears about Anna's messages after the block.");
}

async function leaving() {
  const at = `/groups/${group.id}`;
  // Dana joins first, so that there is someone to look at what stays.
  good(await dana.put(`/concerts/${concert.id}/plan`, plan()));
  good(await dana.post(`${at}/request`, { note: '' }));
  const { requests } = good(await anna.get(at));
  good(await anna.post(`${at}/requests/${requests[0].membershipId}`, { accept: true }));
  check(good(await dana.get(`${at}/messages`)).some((m) => m.sender.id === anna.id), "Dana reads Anna's messages.", answers.at(-1));

  const sessions = good(await cara.get('/auth/sessions'));
  check(sessions.length === 1 && sessions[0].isCurrent && sessions[0].name === "Cara's phone", 'Cara sees the phone they are signed in on.', answers.at(-1));
  good(await cara.delete('/auth/sessions'), 204);
  for (const path of ['/auth/session', '/profile', '/chats']) refused(await cara.get(path), 'not_signed_in');
  refused(await cara.authorize(`private-user.${cara.id}`), 'not_signed_in');
  check(good(await cara.get(`/concerts/${added.id}`)).addedByMe === null, 'With the old token Cara is only a guest.', answers.at(-1));

  const going = good(await guest.get(`/concerts/${concert.id}`)).goingCount;
  good(await heard(dana, 'groups', () => anna.delete('/auth/account')), 204);
  refused(await anna.get('/auth/session'), 'not_signed_in');
  refused(await dana.get(`/users/${anna.id}`), 'not_found');
  const seen = good(await dana.get(at));
  check(seen.members.map((m) => m.id).join() === dana.id && seen.viewer.kind === 'organizer' && seen.meetingPoint === null,
    'Dana runs the group now, and Anna and their meeting point are gone.', answers.at(-1));
  check(good(await dana.get(`${at}/messages`)).map((m) => m.sender.id).join() === ben.id, "Anna's messages are gone; Ben's stays, because Dana and Ben have no block.", answers.at(-1));
  check(good(await dana.get('/chats'))[0]?.lastMessage?.sender.id === ben.id, "Anna's last message is gone from the chat list.", answers.at(-1));
  const blocked = good(await ben.get('/blocks'));
  check(blocked.length === 1 && blocked[0].id === anna.id && blocked[0].photoUri === null, 'Ben can still end the block, which would come back with Anna.', answers.at(-1));
  check(good(await guest.get(`/concerts/${concert.id}`)).goingCount === going - 1, 'One person fewer is going.', answers.at(-1), String(going - 1));
  const { kept_blocks: kept, ...traces } = database('traces', anna.id, anna.email);
  check(kept === 1 && Object.keys(traces).length === 0, `Rows that still name Anna, by table: ${JSON.stringify(traces)}`);
}

/** Every answer of the whole run, whoever got it. */
async function privacy() {
  await sleep(1500); // `artisan serve` passes on what the server prints twice a second.
  const isOwnProfile = (a) => a.path === '/profile';
  const isOwnPlan = (a, holder) => holder?.ageRange !== undefined && holder.userId === a.viewerId;
  const look = (answer, value, trail, holder) => {
    if (value === null || typeof value !== 'object') return;
    for (const [key, inner] of Object.entries(value)) {
      const here = [...trail, key];
      const allowed = (isOwnProfile(answer) && here.length === 1 && ['birthDate', 'gender'].includes(key) && value.id === answer.viewerId)
        || (key === 'gender' && trail.at(-1) === 'room' && isOwnPlan(answer, holder));
      if (/^(birth_?date|age|gender|e_?mail|added_?by)$/i.test(key) && !allowed) fail(`"${here.join('.')}" is in an answer.`, answer);
      look(answer, inner, here, value);
    }
  };
  const chat = [...Object.values(texts), point.place, point.note];
  for (const answer of answers) {
    look(answer, answer.json, [], null);
    for (const person of people) {
      check(!passwords.some((p) => answer.text.includes(p)) && !answer.text.includes('$2y$'), 'A password is in an answer.', answer);
      check(!answer.text.includes(person.email), `The email of ${person.name} is in an answer.`, answer);
      check(person.name === answer.who || !answer.text.includes(person.birthDate), `The birth date of ${person.name} is in an answer.`, answer);
    }
    check(answer.who === 'Cara' || !answer.path.startsWith('/concerts') || !answer.text.includes(cara.id), 'It shows who added a concert.', answer);
    if (['Cara', 'Guest'].includes(answer.who)) check(!chat.some((t) => answer.text.includes(t)), 'Someone outside the group got something out of the chat.', answer);
  }
  for (const person of people) {
    const strange = person.strangeEvents();
    check(strange.length === 0, `Live events of ${person.name} carry more than topics: ${JSON.stringify(strange)}`);
  }
  const printed = output.join('');
  const secrets = [...[...people, kid].flatMap((p) => [p.email, p.birthDate, p.token]), ...passwords, '$2y$', ...codes, ...chat];
  check(!secrets.some((s) => printed.includes(s)), 'The server printed an email, password, code, token, birth date or message.');
  const jobs = database('jobs');
  check(jobs.waiting === 0 && jobs.failed === 0, `The queue is not empty: ${JSON.stringify(jobs)}`);
}

// ---------- Run ----------

const began = Date.now();
const guard = setTimeout(() => { console.log(`FAILED  Not finished after ${LONGEST_RUN / 1000} seconds.`); process.exit(1); }, LONGEST_RUN);
try {
  await step('The server runs on its own test database', start);
  await step('1. Everyone signs up with a password and an emailed code; under 18 is refused and not stored', signingIn);
  await step('1. Logging out and in, a wrong password, a forgotten one and a changed one (waits a minute)', passwordsAtTheDoor);
  await step('2. Each phone listens to its own channel only', listening);
  await step("2. Ben finds Anna's group, asks and is accepted, both hear it live", joining);
  await step('3. Chat both ways, once per clientId, and a meeting point for members', chatting);
  await step('3. A stranger, a plain member and a guest are refused everywhere', strangers);
  await step('4. Adding concerts: duplicate, and three a day', addingConcerts);
  await step('4. Three reports close a concert', reportingConcerts);
  await step('5. A block separates two people at once', blocking);
  await step('7. Signing out everywhere ends the token; a deleted account is gone for others', leaving);
} catch (error) {
  if (!(error instanceof CannotGoOn)) throw error;
  console.log('Stopped here: the next steps need this one.');
}
if (answers.length) await step(`6. Nothing private in ${answers.length} answers, the live events and the server's output`, privacy).catch(() => {});
clearTimeout(guard);
stop();
const seconds = Math.round((Date.now() - began) / 1000);
if (failures.length) {
  const errors = output.join('').split(/\r?\n/).filter((l) => /error|critical|stopped by itself|exception/i.test(l)).slice(-10);
  if (errors.length) console.log(`\nThe server said:\n  ${errors.map((l) => l.slice(0, 600)).join('\n  ')}`);
}
console.log(failures.length ? `\n${failures.length} problem(s), ${answers.length} requests, ${seconds} s.` : `\nEverything passed: ${answers.length} requests, ${seconds} s.`);
process.exit(failures.length ? 1 : 0);
