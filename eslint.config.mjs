import js from '@eslint/js';
import next from 'eslint-config-next/core-web-vitals';
import tseslint from 'typescript-eslint';

const config = [
  { ignores: ['**/dist/**', '**/.next/**', '**/artifacts/**', '**/cache/**', '**/next-env.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...next,
  { settings: { next: { rootDir: 'web/' } } },
];

export default config;
