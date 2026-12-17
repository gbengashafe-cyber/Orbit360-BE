import eslint from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import sonarjs from 'eslint-plugin-sonarjs';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import standardResponsePlugin from './eslint-rules/enforce-standard-response.cjs';

const sequelizeCliFiles = ['config/**/*.js', '**/migrations/**/*.js', '**/seeders/**/*.js'];

export default defineConfig(
  globalIgnores(['dist/', 'coverage/', '**/*.d.ts', 'tests/**', '**/__tests__/**', '**/*.test.*']),
  sonarjs.configs.recommended,
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js'],
    ignores: sequelizeCliFiles,
    plugins: {
      custom: standardResponsePlugin,
    },
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'custom/enforce-standard-response': 'error',
      '@typescript-eslint/no-explicit-any': 'off',

      // --- Slow sonarjs rules ---
      'sonarjs/deprecation': 'off', // replaced by @typescript-eslint/no-deprecated
      'sonarjs/aws-restricted-ip-admin-access': 'off',
      'sonarjs/no-redundant-assignments': 'off',
      'sonarjs/no-dead-store': 'off',

      // --- Google TypeScript style (non-formatting rules) ---
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'guard-for-in': 'error',
      'no-restricted-syntax': [
        'error',
        { selector: 'ExportDefaultDeclaration', message: 'Use named exports.' },
        { selector: 'TSEnumDeclaration[const=true]', message: "Don't use const enum." },
      ],

      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'as', objectLiteralTypeAssertions: 'never' }],
      '@typescript-eslint/explicit-member-accessibility': ['error', { accessibility: 'no-public' }],

      // Type-aware rules
      '@typescript-eslint/only-throw-error': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-deprecated': 'warn',

      // Start as warnings, then promote to 'error' once the noise is under control.
      '@typescript-eslint/array-type': ['warn', { default: 'array-simple' }],
      '@typescript-eslint/consistent-type-definitions': ['warn', 'interface'],
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'typeLike', format: ['PascalCase'] },
        { selector: 'variable', format: ['camelCase', 'UPPER_CASE'] },
        { selector: 'function', format: ['camelCase'] },
        { selector: 'enumMember', format: ['UPPER_CASE'] },
      ],
    },
  },
  {
    // Tool config files (e.g. eslint.config.js) require default exports.
    files: ['*.config.{js,ts,mjs,cjs}'],
    rules: {
      'no-restricted-syntax': ['error', { selector: 'TSEnumDeclaration[const=true]', message: "Don't use const enum." }],
    },
  },
  {
    files: ['**/*.cjs', '.sequelizerc', ...sequelizeCliFiles],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      sourceType: 'commonjs',
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },

  // Must stay after all other configs so it can turn off conflicting rules.
  eslintConfigPrettier,

  // eslint-config-prettier disables curly, so re-enable it last.
  // Safe with Prettier: only 'multi-line' and 'multi-or-nest' conflict.
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.cjs'],
    rules: {
      curly: ['error', 'all'],
    },
  },
);
