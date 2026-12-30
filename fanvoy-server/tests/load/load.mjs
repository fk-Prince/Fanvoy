// How the server does with many people at once. It only reads public pages and holds live connections open: it signs nobody
// in and writes nothing. It still keeps a server busy, so it only runs against an address you name as a test server.
//
//   node tests/load/load.mjs --test-server=http://127.0.0.1:8003 [--people=20] [--seconds=50]
//        [--live=ws://127.0.0.1:8093 --live-key=... --connections=100] [--slowest=1000]
//
// Ends with code 1 when more than 1 in 100 answers is an error, a live connection fails, or 95 in 100 answers take longer
// than --slowest milliseconds.
// All of it comes from one network, and guests may ask 240 times a minute from one. More is refused with 429, on purpose. Those
// are counted apart: they are quick and say nothing about the speed. To measure more, run it from several networks.

const options = Object.fromEntries(process.argv.slice(2).map((word) => {
  const [, name, value] = /^--([a-z-]+)=(.*)$/.exec(word) ?? stop(`"${word}" is not an option. Write --name=value.`);
  return [name, value];
}));
const KNOWN = ['test-server', 'people', 'seconds', 'live', 'live-key', 'connections', 'slowest'];
const unknown = Object.keys(options).find((name) => !KNOWN.includes(name));
if (unknown) stop(`--${unknown} is not an option.`);

function stop(why) {
  console.error(`Stopped, nothing was sent: ${why}`);
  process.exit(2);
}

function address(name, protocols) {
  const text = options[name] ?? '';
  const url = URL.canParse(text) ? new URL(text) : stop(`--${name} is not an address.`);
  if (!protocols.includes(url.protocol)) stop(`--${name} must start with ${protocols.join('// or ')}//.`);
  if (url.pathname !== '/' || url.search || url.username) stop(`--${name} must be only the address, without anything after it.`);
  return url.origin === 'null' ? `${url.protocol}//${url.host}` : url.origin;
}

function number(name, usual, most) {
  const value = Number(options[name] ?? usual);
  return Number.isInteger(value) && value >= 1 && value <= most ? value : stop(`--${name} must be a whole number from 1 to ${most}.`);
}

if (!options['test-server']) stop('name the server with --test-server=http://... Never the one that real people use.');
const SERVER = address('test-server', ['http:', 'https:']);
const PEOPLE = number('people', 20, 500);
const SECONDS = number('seconds', 50, 900);
const SLOWEST = number('slowest', 1000, 60_000);
const LIVE = options.live ? address('live', ['ws:', 'wss:']) : null;
// The live connections must belong to the same server that was named.
if (LIVE && new URL(LIVE).hostname !== new URL(SERVER).hostname) stop('--live must be on the same computer as --test-server.');
if (LIVE && !options['live-key']) stop('--live also needs --live-key (REVERB_APP_KEY).');
const CONNECTIONS = LIVE ? number('connections', 100, 5000) : 0;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const times = [];
const count = { good: 0, limited: 0, wrong: 0 };
const problems = new Map();
const problem = (text) => problems.set(text, (problems.get(text) ?? 0) + 1);

async function ask(path) {
  const start = performance.now();
  try {
    const answer = await fetch(`${SERVER}/api/v1${path}`, { headers: { Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    const text = await answer.text();
    if (answer.status === 429) return void count.limited++;
    if (!answer.ok) throw new Error(`answer ${answer.status}`);
    const body = JSON.parse(text);
    times.push(performance.now() - start);
    count.good++;
    return body;
  } catch (error) {
    count.wrong++;
    problem(`${path.replace(/\/[^/]*\d[^/]*$/, '/…')}: ${error.cause?.code ?? error.message}`);
  }
}

/** Looks at the list, reads for a moment, opens a concert, and so on. */
async function person(until) {
  await sleep(Math.random() * 2000);
  while (Date.now() < until) {
    const list = await ask('/concerts');
    await sleep(500 + Math.random() * 1500);
    const concerts = Array.isArray(list) ? list : list?.concerts ?? list?.items ?? [];
    const one = concerts[Math.floor(Math.random() * concerts.length)];
    if (one?.id && Date.now() < until) await ask(`/concerts/${encodeURIComponent(one.id)}`);
    await sleep(500 + Math.random() * 1500);
    if (Date.now() < until) await ask('/artists');
    await sleep(500 + Math.random() * 1500);
  }
}

const live = { open: 0, failed: 0, lost: 0 };
let ending = false;
/** A phone without an account: it is let in, but hears nothing. */
function connect() {
  return new Promise((done) => {
    const socket = new WebSocket(`${LIVE}/app/${encodeURIComponent(options['live-key'])}?protocol=7&client=load&version=1.0`);
    let isIn = false;
    const timer = setTimeout(() => socket.close(), 15_000);
    socket.onmessage = ({ data }) => {
      const { event } = JSON.parse(data);
      if (event === 'pusher:connection_established') { isIn = true; live.open++; clearTimeout(timer); done(socket); }
      if (event === 'pusher:ping') socket.send('{"event":"pusher:pong","data":{}}');
      if (event === 'pusher:error') problem(`live: ${data.slice(0, 120)}`);
    };
    socket.onerror = () => {};
    socket.onclose = () => {
      clearTimeout(timer);
      if (ending) return;
      if (isIn) live.lost++; else { live.failed++; done(null); }
    };
  });
}

console.log(`Test server: ${SERVER}. ${PEOPLE} people for ${SECONDS} seconds${LIVE ? `, ${CONNECTIONS} live connections` : ''}.`);
const up = await fetch(`${SERVER}/up`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
if (!up?.ok) stop('the server does not answer at /up.');

const sockets = [];
for (let i = 0; i < CONNECTIONS; i += 25) {
  sockets.push(...await Promise.all(Array.from({ length: Math.min(25, CONNECTIONS - i) }, connect)));
}
const until = Date.now() + SECONDS * 1000;
await Promise.all(Array.from({ length: PEOPLE }, () => person(until)));
ending = true;
sockets.forEach((socket) => socket?.close());

times.sort((a, b) => a - b);
const at = (share) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * share))] ?? 0);
console.log(`Answers: ${count.good} good (${(count.good / SECONDS).toFixed(1)} a second), ${count.limited} refused by the limit for one network, ${count.wrong} wrong`);
console.log(`Time: half within ${at(0.5)} ms, 95 in 100 within ${at(0.95)} ms, slowest ${at(1)} ms`);
if (LIVE) console.log(`Live connections: ${live.open} opened, ${live.failed} failed, ${live.lost} lost`);
for (const [text, times_] of [...problems].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${times_} × ${text}`);

const reasons = [
  count.good === 0 && 'there was no good answer',
  count.wrong > (count.good + count.wrong) / 100 && 'too many wrong answers',
  at(0.95) > SLOWEST && `95 in 100 answers took longer than ${SLOWEST} ms`,
  live.failed + live.lost > 0 && 'live connections failed',
].filter(Boolean);
console.log(reasons.length ? `NOT good enough: ${reasons.join(', ')}.` : 'Good enough.');
process.exit(reasons.length ? 1 : 0);
