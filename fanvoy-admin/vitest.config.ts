import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  test: {
    projects: [
      {
        // Rules and components, without a server.
        plugins: [vue()],
        resolve: { alias: { '~': at('./app'), '#shared': at('./shared') } },
        test: { name: 'unit', include: ['test/unit/**/*.test.ts'], environment: 'happy-dom', setupFiles: ['test/unit/setup.ts'] },
      },
      {
        // The built website with the made-up server behind it. Run `npm run build` first.
        test: { name: 'site', include: ['test/site/**/*.test.ts'], environment: 'node', globalSetup: ['test/site/start.ts'], fileParallelism: false },
      },
    ],
  },
});
