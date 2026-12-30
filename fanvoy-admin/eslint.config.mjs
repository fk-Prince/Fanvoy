import withNuxt from './.nuxt/eslint.config.mjs';

export default withNuxt({
  rules: {
    '@typescript-eslint/no-explicit-any': 'error',
    'vue/multi-word-component-names': 'off',
    'vue/require-default-prop': 'off',
    'vue/html-self-closing': ['error', { html: { void: 'any' } }],
    'vue/no-v-html': 'error',
  },
}).prepend({ ignores: ['.output/**', '.impeccable/**', 'shared/types/admin-api.ts'] });
