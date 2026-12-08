export default [
  {
    files: ['src/**/*.js', 'tests/**/*.mjs', 'build.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        window: 'readonly', document: 'readonly', localStorage: 'readonly', indexedDB: 'readonly', navigator: 'readonly',
        location: 'readonly', history: 'readonly', fetch: 'readonly', AbortController: 'readonly', setTimeout: 'readonly',
        clearTimeout: 'readonly', Node: 'readonly', FormData: 'readonly', CustomEvent: 'readonly', Blob: 'readonly', URL: 'readonly',
        structuredClone: 'readonly', CSS: 'readonly', console: 'readonly', Intl: 'readonly', process: 'readonly',
      },
    },
    rules: { 'no-unused-vars': 'error', 'no-undef': 'error', eqeqeq: 'error', 'no-shadow': 'off' },
  },
];
