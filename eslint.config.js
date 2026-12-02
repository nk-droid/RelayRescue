import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const scope = (dir, scopeGlobals) => ({
  extends: [js.configs.recommended, ...tseslint.configs.recommended],
  files: [`src/${dir}/**/*.ts`],
  languageOptions: {
    ecmaVersion: 2023,
    globals: scopeGlobals,
    parserOptions: {
      project: [`./src/${dir}/tsconfig.json`],
      tsconfigRootDir: import.meta.dirname,
    },
  },
  rules: {
    '@typescript-eslint/no-floating-promises': [
      'error',
      {
        allowForKnownSafeCalls: [
          { from: 'package', name: ['describe', 'it'], package: 'node:test' },
        ],
      },
    ],
    '@typescript-eslint/no-unused-vars': 'off',
    'no-unused-vars': 'off',
  },
});

export default defineConfig([
  { ignores: ['**/node_modules/**', '**/dist/**'] },
  scope('shared', globals.browser),
  scope('server', globals.node),
  scope('client', globals.browser),
]);
