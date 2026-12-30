const { defineConfig } = require('eslint/config');
const expo = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expo,
  { ignores: ['dist/*', 'node_modules/*', '.expo/*', '.claude/*', 'fanvoy-logo/*'] },
  {
    // Screens reach data through hooks, so moving from sample data to the API never touches them.
    files: ['src/app/**', 'src/features/**', 'src/components/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['@/services/sample*'], message: 'Use a hook from @/hooks/queries.' }] }],
    },
  },
]);
