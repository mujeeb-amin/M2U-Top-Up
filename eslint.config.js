import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['**/node_modules/**', '**/node_modules.*/**', '**/dist/**', '**/.override-repro/**', 'files/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js', '**/*.jsx'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node, React: 'readonly' },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    files: ['**/*.jsx'],
    rules: {
      // ESLint core does not count JSX component references as variable usage.
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z]' }],
    },
  },
  {
    files: ['scripts/transaction-modal-qa.mjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['scripts/email-otp-browser-qa.mjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['backend/scripts/admin-provisioning.mjs'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ['scripts/security-isolated-qa.mjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['scripts/auth-session-http-qa.mjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['scripts/sidebar-navigation-qa.mjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: [
      'scripts/prepare-demo-db.mjs',
      'scripts/migrate-demo.mjs',
      'scripts/start-demo.mjs',
      'scripts/verify-demo.mjs',
      'scripts/migrate-neon-demo.mjs',
      'scripts/verify-neon-demo.mjs',
    ],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
];
