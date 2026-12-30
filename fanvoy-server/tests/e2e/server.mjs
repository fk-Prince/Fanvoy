// Starts the real server on test ports, receives its email, and always stops what it started.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const DATABASE = 'fanvoy_test_e2e';
const HTTP_PORT = 8003;
const LIVE_PORT = 8093;
const LIVE_KEY = 'e2e-key';
export const API = `http://127.0.0.1:${HTTP_PORT}/api/v1`;
export const LIVE = `ws://127.0.0.1:${LIVE_PORT}/app/${LIVE_KEY}?protocol=7&client=js&version=8.4.0`;

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const children = [];
/** Everything the three processes printed. Used to explain a failure and to look for private data. */
export const output = [];
let environment;
let mailServer;

function phpEnvironment(mailPort) {
  if (!DATABASE.startsWith('fanvoy_test')) throw new Error('Refused: not a test database.');
  return {
    ...process.env,
    PHP_INI_SCAN_DIR: [path.join(ROOT, 'php'), path.join(HERE, 'php')].join(path.delimiter),
    APP_ENV: 'local', APP_DEBUG: 'false', APP_URL: `http://127.0.0.1:${HTTP_PORT}`,
    DB_CONNECTION: 'pgsql', DB_DATABASE: DATABASE, DB_URL: '', ACCOUNT_DELETION: 'true',
    CACHE_STORE: 'database', QUEUE_CONNECTION: 'database', SESSION_DRIVER: 'database',
    // Errors go to this script and not into the log files of the project.
    LOG_CHANNEL: 'stderr', LOG_LEVEL: 'warning',
    // The post office is this script.
    MAIL_MAILER: 'smtp', MAIL_URL: `smtp://127.0.0.1:${mailPort}`, MAIL_SCHEME: 'smtp', MAIL_USERNAME: '', MAIL_PASSWORD: '',
    BROADCAST_CONNECTION: 'reverb', REVERB_APP_ID: 'e2e', REVERB_APP_KEY: LIVE_KEY, REVERB_APP_SECRET: randomBytes(16).toString('hex'),
    REVERB_HOST: '127.0.0.1', REVERB_PORT: String(LIVE_PORT), REVERB_SCHEME: 'http',
    REVERB_SERVER_HOST: '127.0.0.1', REVERB_SERVER_PORT: String(LIVE_PORT),
    // Nothing may leave this computer.
    EXPO_PUSH_ENABLED: 'false', IDENTITY_PROVIDER: '', GOOGLE_CLIENT_IDS: '', APPLE_CLIENT_IDS: '',
    SUPABASE_S3_ENDPOINT: '', SUPABASE_S3_REGION: '', SUPABASE_S3_KEY: '', SUPABASE_S3_SECRET: '',
  };
}

/** Runs db.php and gives back what it answers. */
export function database(...args) {
  const text = execFileSync('php', [path.join(HERE, 'db.php'), ...args], {
    cwd: ROOT, env: environment, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const line = text.split(/\r?\n/).find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(`db.php ${args[0]} gave no answer:\n${text}`);
  return JSON.parse(line.slice(7));
}

export async function start() {
  for (const port of [HTTP_PORT, LIVE_PORT]) {
    if (await isListening(port)) throw new Error(`Port ${port} is in use. Is another check still running?`);
  }
  environment = phpEnvironment(await startMail());
  const marker = `E2E ${randomBytes(6).toString('hex')}`;
  database('prepare', marker);

  // Without --no-reload, artisan drops these variables and the server would use the database in .env.
  run('serve', '--host=127.0.0.1', `--port=${HTTP_PORT}`, '--no-reload');
  run('reverb:start', '--host=127.0.0.1', `--port=${LIVE_PORT}`);
  run('queue:work', '--sleep=1', '--tries=1');
  await Promise.all([HTTP_PORT, LIVE_PORT].map(waitForPort));

  // Only reads, and proves which database answers before anything is written through the API.
  const artists = await (await fetch(`${API}/artists`)).json();
  if (!Array.isArray(artists) || !artists.some((a) => a.name === marker)) {
    throw new Error('The running server does not use the test database. Stopped before writing anything.');
  }
}

export function stop() {
  for (const child of children.splice(0)) {
    if (child.exitCode !== null) continue;
    if (process.platform === 'win32') {
      // The tree of this child only: `artisan serve` starts a second php.
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    }
  }
  mailServer?.close();
}
process.on('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => process.exit(130));

function run(...args) {
  const child = spawn('php', ['artisan', ...args], {
    cwd: ROOT, env: environment, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => output.push(text));
  child.on('error', (error) => output.push(`${args[0]}: ${error.message}\n`));
  child.on('exit', (code) => children.includes(child) && output.push(`${args[0]} stopped by itself with code ${code}\n`));
}

function isListening(port) {
  return new Promise((done) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => { socket.destroy(); done(true); });
    socket.once('error', () => done(false));
  });
}

async function waitForPort(port) {
  for (const end = Date.now() + 30_000; Date.now() < end; await sleep(200)) {
    if (await isListening(port)) return;
  }
  throw new Error(`Nothing listens on port ${port} after 30 seconds.`);
}

// ---------- Email ----------

const letters = [];

/** The code in the next email to this address that was not read yet. It stands on a line of its own, for scripts/last-code.ps1 too. */
export async function codeFor(address) {
  return (await letterFor(address, /^\s*(\d{6})\s*$/m))[1];
}

/** Takes the next unread email to this address that matches, and gives back the match. */
export async function letterFor(address, pattern) {
  for (const end = Date.now() + 10_000; Date.now() < end; await sleep(50)) {
    const index = letters.findIndex((l) => l.to === address && pattern.test(l.text));
    if (index >= 0) return letters.splice(index, 1)[0].text.match(pattern);
  }
  throw new Error(`No email with ${pattern} arrived within 10 seconds.`);
}

/** Just enough SMTP to take a letter from Laravel. Only this computer can reach it. */
function startMail() {
  mailServer = net.createServer((socket) => {
    let buffer = '';
    let to = '';
    let inLetter = false;
    const say = (line) => socket.write(`${line}\r\n`);
    socket.setEncoding('utf8').on('error', () => {});
    say('220 e2e');
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (;;) {
        const end = buffer.indexOf(inLetter ? '\r\n.\r\n' : '\r\n');
        if (end < 0) return;
        const part = buffer.slice(0, end);
        buffer = buffer.slice(end + (inLetter ? 5 : 2));
        if (inLetter) {
          inLetter = false;
          letters.push({ to, text: part.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))) });
          say('250 taken');
        } else if (/^RCPT TO:/i.test(part)) {
          to = part.match(/<(.*)>/)?.[1].toLowerCase() ?? '';
          say('250 ok');
        } else if (/^DATA/i.test(part)) {
          inLetter = true;
          say('354 go on');
        } else if (/^QUIT/i.test(part)) {
          say('221 bye');
          socket.end();
        } else say('250 ok');
      }
    });
  });
  return new Promise((done, fail) => {
    mailServer.once('error', fail);
    mailServer.listen(0, '127.0.0.1', () => done(mailServer.address().port));
  });
}
