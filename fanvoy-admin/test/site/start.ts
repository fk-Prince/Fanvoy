import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
export const SITE = 'http://127.0.0.1:3199';
export const FAKE = 'http://127.0.0.1:8199';
export const SECRET = 'only-for-tests-0123456789-0123456789';
export const SITE_KEY = 'made-up-site-key-0123456789-0123456789';

export function run(file: string, env: Record<string, string>): ChildProcess {
  const { PATH, SystemRoot, TEMP } = process.env;
  return spawn(process.execPath, [file], { cwd: root, env: { PATH, SystemRoot, TEMP, ...env }, stdio: 'pipe' });
}
async function answers(address: string) {
  for (let i = 0; i < 100; i++) {
    if (await fetch(address).then(() => true, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${address} does not answer. Was the website built (npm run build)?`);
}

/** As scripts\start.ps1 starts it. */
export const localEnv = { HOST: '127.0.0.1', NODE_ENV: 'production', NUXT_LOCAL_ONLY: 'true', NUXT_LONGEST_BODY: '20000', NUXT_APP_SECRET: SECRET, NUXT_API_URL: FAKE, NUXT_ADMIN_SITE_KEY: SITE_KEY };

/** Starts the built website and the made-up server, both on ports of their own, and stops exactly those two afterwards. */
export default async function setup() {
  const started = [run('fake/server.ts', { FAKE_PORT: '8199', FAKE_SITE_KEY: SITE_KEY }), run('.output/server/index.mjs', { ...localEnv, PORT: '3199' })];
  for (const p of started) p.stderr?.on('data', (text) => process.stderr.write(String(text)));
  await Promise.all([answers(`${FAKE}/__fake`), answers(`${SITE}/sign-in`)]);
  return () => { for (const p of started) p.kill(); };
}
