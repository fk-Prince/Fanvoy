const preset = require('jest-expo/jest-preset');

/** The preset lists packages that need compiling. The Intl polyfills are published as ES modules too. */
const transformIgnorePatterns = preset.transformIgnorePatterns.map((pattern) =>
  pattern.replace('(?!(', '(?!(@formatjs|'));

module.exports = {
  preset: 'jest-expo',
  setupFiles: ['./jest.env.js', './jest.setup.ts'],
  testMatch: ['**/__tests__/**/*.test.ts?(x)'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  transformIgnorePatterns,
  // Screen tests render whole forms, which is slow on a busy computer.
  testTimeout: 20000,
};
