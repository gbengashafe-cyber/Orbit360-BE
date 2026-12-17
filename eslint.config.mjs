import eslint from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import prettierPlugin from 'eslint-plugin-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import standardResponsePlugin from './eslint-rules/enforce-standard-response.cjs';

const sequelizeCliFiles = ['config/**/*.js', '**/migrations/**/*.js', '**/seeders/**/*.js'];

export default defineConfig(
  globalIgnores(['dist/']),
  sonarjs.configs.recommended,
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js'],
    ignores: sequelizeCliFiles,
    plugins: {
      prettier: prettierPlugin,
      custom: standardResponsePlugin,
    },
    languageOptions: {
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'prettier/prettier': ['error', { endOfLine: 'lf' }],
      'custom/enforce-standard-response': 'error',
      '@typescript-eslint/no-explicit-any': 'off',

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
      '@typescript-eslint/only-throw-error': 'error', // needs type info
      '@typescript-eslint/no-floating-promises': 'error', // needs type info; not strictly Google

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
    // Tool config files require default exports.
    files: ['*.config.{js,ts,mjs,cjs}'],
    rules: {
      'no-restricted-syntax': ['error', { selector: 'TSEnumDeclaration[const=true]', message: "Don't use const enum." }],
    },
  },
  {
    files: ['**/*.cjs', '.sequelizerc', ...sequelizeCliFiles],
    extends: [tseslint.configs.disableTypeChecked],
    plugins: {
      prettier: prettierPlugin,
    },
    languageOptions: {
      sourceType: 'commonjs',
      globals: globals.node,
    },
    rules: {
      'prettier/prettier': ['error', { endOfLine: 'lf' }],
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
