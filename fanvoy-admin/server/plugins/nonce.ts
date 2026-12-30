import { defineNitroPlugin } from 'nitropack/runtime';
import { useServerHooks } from 'nuxt/server';

/** Only the parts that Nuxt writes, never the page itself: text from people must not get a nonce. */
export default defineNitroPlugin((nitro) => {
  useServerHooks().hook('render:html', (html, { event }) => {
    const nonce = event.context.nonce as string;
    html.head = withNonce(html.head, nonce);
    html.bodyPrepend = withNonce(html.bodyPrepend, nonce);
    html.bodyAppend = withNonce(html.bodyAppend, nonce);
  });

  // Nobody needs to know what this website is made with.
  nitro.hooks.hook('beforeResponse', (event) => event.node.res.removeHeader('X-Powered-By'));
});
