import { defineHandler } from 'nuxt/server';

/** For a monitor: this website runs. It says nothing else, and does not ask the Fanvoy server, which has `/up` for that. */
export default defineHandler(() => Response.json({ status: 'ok' }));
