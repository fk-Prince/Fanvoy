// A phone: signs in, asks the API and listens for live updates. Every answer is kept for the privacy check at the end.
import { request } from 'node:http';
import { API, LIVE, codeFor, sleep } from './server.mjs';

export const answers = [];
let phones = 0;
const TOPICS = ['chat', 'groups', 'concerts', 'profile', 'safety'];

export class Phone {
  constructor(name, details = {}) {
    // Each phone has a network of its own, because sign-in is limited per network.
    Object.assign(this, { name, events: [], from: `127.0.1.${++phones}`, ...details });
  }

  async call(method, path, body) {
    const headers = { Accept: 'application/json' };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const { status, text } = await new Promise((resolve, reject) => {
      const sending = request(API + path, { method, headers, localAddress: this.from, signal: AbortSignal.timeout(20_000) }, async (response) => {
        const parts = await response.toArray().catch(reject);
        resolve({ status: response.statusCode, text: Buffer.concat(parts ?? []).toString() });
      });
      sending.on('error', reject).end(body === undefined ? undefined : JSON.stringify(body));
    });
    let json;
    try { json = text === '' ? undefined : JSON.parse(text); } catch { json = undefined; }
    const answer = { who: this.name, viewerId: this.id, method, path, sent: body, status, text, json };
    answers.push(answer);
    return answer;
  }

  get(path) { return this.call('GET', path); }
  post(path, body) { return this.call('POST', path, body); }
  put(path, body) { return this.call('PUT', path, body); }
  delete(path) { return this.call('DELETE', path); }

  /** The answer holds a challenge: the code in the email only works together with it. */
  async askCode() {
    const answer = await this.post('/auth/email-code', { email: this.email });
    this.challenge = answer.json?.challenge;
    return answer;
  }

  signUp(code, challenge = this.challenge) { return this.withCode('/auth/sign-up', this.password, code, challenge); }

  resetPassword(password, code) { return this.withCode('/auth/password/reset', password, code, this.challenge); }

  withCode(path, password, code, challenge) {
    return this.post(path, { email: this.email, password, challenge, code, deviceName: `${this.name}'s phone` });
  }

  signIn(password = this.password) {
    return this.post('/auth/sign-in', { method: 'password', email: this.email, password, deviceName: `${this.name}'s phone` });
  }

  readCode() { return codeFor(this.email); }

  // ---------- Live updates ----------

  /** Opens the socket. */
  async connect() {
    this.socket = new WebSocket(LIVE);
    this.frames = [];
    this.socket.addEventListener('message', ({ data }) => {
      const frame = JSON.parse(data);
      if (typeof frame.data === 'string') frame.data = JSON.parse(frame.data);
      if (frame.event === 'pusher:ping') this.socket.send('{"event":"pusher:pong","data":{}}');
      else if (frame.event.startsWith('pusher')) this.frames.push(frame);
      else this.events.push(frame);
    });
    this.socketId = (await this.frame('pusher:connection_established')).data.socket_id;
  }

  authorize(channel) { return this.post('/broadcasting/auth', { socket_id: this.socketId, channel_name: channel }); }

  subscribe(channel, auth) {
    this.frames = [];
    this.socket.send(JSON.stringify({ event: 'pusher:subscribe', data: { channel, auth } }));
    return this.frame('pusher_internal:subscription_succeeded', 'pusher:error', 'pusher:subscription_error');
  }

  async frame(...names) {
    for (const end = Date.now() + 5000; Date.now() < end; await sleep(20)) {
      const found = this.frames.find((f) => names.includes(f.event));
      if (found) return found;
    }
    throw new Error(`${this.name}'s socket did not get ${names.join(' or ')}.`);
  }

  /** Runs `work` and tells whether an event with this topic arrives because of it. */
  async hears(topic, work, wait = 3000) {
    await sleep(150); // Whatever is still on its way belongs to the step before.
    const from = this.events.length;
    const result = await work();
    const heard = () => this.events.slice(from).some((e) => e.data?.topics?.includes(topic));
    for (const end = Date.now() + wait; Date.now() < end && !heard(); await sleep(20));
    return [heard(), result];
  }

  /** Events that are anything else than `changed` with known topics on the person's own channel. */
  strangeEvents() {
    return this.events.filter((e) => e.event !== 'changed' || e.channel !== `private-user.${this.id}`
      || Object.keys(e.data).join() !== 'topics' || !e.data.topics.length || !e.data.topics.every((t) => TOPICS.includes(t)));
  }
}
