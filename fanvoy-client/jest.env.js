/** Tests use the settings of .env.example, so that they never depend on the .env of one computer. */
const { readFileSync } = require('node:fs');

for (const line of readFileSync(require.resolve('./.env.example'), 'utf8').split(/\r?\n/)) {
  const [, name, value] = /^(EXPO_PUBLIC_\w+)=(.*)$/.exec(line) ?? [];
  if (name) process.env[name] = value;
}
