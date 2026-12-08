export default [
  { ignores: ['docs/**', 'dist/**'] },
  {
    files: ['src/**/*.js', 'tests/**/*.mjs', 'build.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        window: 'readonly', sessionStorage: 'readonly', caches: 'readonly', document: 'readonly', localStorage: 'readonly', indexedDB: 'readonly', navigator: 'readonly',
        location: 'readonly', history: 'readonly', fetch: 'readonly', AbortController: 'readonly', setTimeout: 'readonly',
        clearTimeout: 'readonly', Node: 'readonly', FormData: 'readonly', CustomEvent: 'readonly', HTMLInputElement: 'readonly', Blob: 'readonly', URL: 'readonly',
        structuredClone: 'readonly', queueMicrotask: 'readonly', getComputedStyle: 'readonly', Event: 'readonly', HTMLInputElement: 'readonly', CSS: 'readonly', console: 'readonly', Intl: 'readonly', process: 'readonly',
      },
    },
    rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }], 'no-undef': 'error', eqeqeq: 'error', 'no-shadow': 'off' },
  },
  {
    files: ['src/web/sw.js'],
    languageOptions: { sourceType: 'script', globals: { self: 'readonly', caches: 'readonly', Response: 'readonly', fetch: 'readonly', URL: 'readonly' } },
  },
];
