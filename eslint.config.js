import js from '@eslint/js';
import globals from 'globals';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-chrome-store/**',
      '**/dist-edge/**',
      '**/dist-firefox/**',
      '**/release/**',
      '**/node_modules/**',
      '**/coverage/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['apps/web/public/theme-init.js'],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      'no-unused-vars': ['error', { caughtErrorsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['**/*.mjs', '**/*.config.{js,ts}'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
    },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-properties': [
        'error',
        {
          property: 'innerHTML',
          message: 'innerHTML is prohibited by NFR-SEC-001; use safe DOM text nodes or React elements.',
        },
        {
          property: 'outerHTML',
          message: 'outerHTML is prohibited by NFR-SEC-001.',
        },
        {
          property: 'dangerouslySetInnerHTML',
          message: 'dangerouslySetInnerHTML is strictly prohibited by NFR-SEC-001.',
        },
        {
          property: 'insertAdjacentHTML',
          message: 'insertAdjacentHTML is prohibited by NFR-SEC-001.',
        },
        {
          property: 'srcdoc',
          message: 'srcdoc is prohibited by NFR-SEC-001.',
        },
        {
          property: 'write',
          object: 'document',
          message: 'document.write is prohibited by NFR-SEC-001.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
          message: 'dangerouslySetInnerHTML is strictly prohibited by NFR-SEC-001.',
        },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Compile-time & lint isolation for pure domain package (NFR-REL-003, ADR-0001)
    files: ['packages/shared/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['react', 'react-*'], message: 'packages/shared must have zero React imports (NFR-REL-003).' },
            { group: ['@mantine/*'], message: 'packages/shared must have zero UI library imports (NFR-REL-003).' },
            { group: ['idb', 'chrome*'], message: 'packages/shared must have zero browser/extension imports (NFR-REL-003).' },
            { group: ['@xbm/web*', '@xbm/extension*'], message: 'packages/shared cannot depend on apps.' },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: {
      globals: globals.browser,
    },
    plugins: {
      'jsx-a11y': jsxA11y,
      'react-hooks': reactHooks,
    },
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@xbm/extension*'], message: 'apps/web must communicate with extension only via @xbm/shared contracts.' },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/extension/src/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.browser,
        chrome: 'readonly',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['react', 'react-*', '@mantine/*'], message: 'apps/extension must remain vanilla TypeScript without React/Mantine (ADR-0003).' },
            { group: ['@xbm/web*'], message: 'apps/extension must not import from apps/web.' },
          ],
        },
      ],
    },
  },
);
