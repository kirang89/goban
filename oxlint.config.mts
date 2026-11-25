import cloudflare from '@cloudflare/oxlint-config';

// Extends @cloudflare/oxlint-config (which builds on @nkzw/oxlint-config), pinned in package.json.
// Skipped from it: the React and jsx-a11y rules and the vitest rules (nothing here uses them), the
// type-aware typescript/* rules (they need the tsrs backend; `just typecheck` already runs tsc with
// checkJs), and the nkzw `no-console` exemptions for server entry points (Cloudflare Workers-style
// paths that do not exist here).
/** @type {import('oxlint').OxlintConfig} */
export default {
  extends: [cloudflare],
  env: { browser: true, node: true, es2024: true },
  ignorePatterns: ['**/node_modules/**', 'verify/.lake/**', 'tla/traces/**'],
  options: { typeAware: false },
  rules: {
    // Rules switched off for this codebase, each with its reason.
    curly: 'off', // The code uses braceless one-line `if (x) return y;` throughout (600 hits).
    'typescript/array-type': 'off', // The .d.mts files use `readonly T[]`; the preset wants `ReadonlyArray<T>`.
    'unicorn/numeric-separators-style': 'off', // Style only; 13 hits across constants and test data.
    'unicorn/text-encoding-identifier-case': 'off', // 'utf-8' is the WHATWG label that SGF CA[] values and TextDecoder use.
    'unicorn/consistent-function-scoping': 'off', // Small helpers are kept next to the code that uses them.
    'unicorn/prefer-single-call': 'off', // tla/replay.mjs lists pushes one per line to mirror the model's fields.
    'unicorn/prefer-structured-clone': 'off', // The tests use JSON round-trips on purpose to check plain data.
    'unicorn/prefer-set-has': 'off', // Would change src/game.mjs constants to Sets; leave to the owner.
    'unicorn/prefer-string-replace-all': 'off', // Would change src/sgf.mjs; no behaviour benefit.
    'unicorn/prefer-string-raw': 'off', // Same: src/sgf.mjs escapes read better as written.
    'unicorn/prefer-at': 'off', // One hit in src/sgf.mjs; not worth touching parser code.
    'unicorn/catch-error-name': 'off', // The code names catch variables for what failed.
    'unicorn/prefer-import-meta-properties': 'off', // One hit in tla/replay.mjs.
    'react/button-has-type': 'off', // The two hits are DOM buttons made with createElement; no form around them.
    '@nkzw/no-instanceof': 'off', // Errors and DOM nodes are checked with instanceof in a few places.
    'quality/no-array-filter-map': 'off', // Two hits in src/game.mjs; rewriting changes hot code for no gain.
    // Only the console.log and console.error calls in the CLI scripts are allowed (see overrides).
    'no-console': ['error', { allow: ['warn', 'error'] }],
    'no-empty': ['error', { allowEmptyCatch: true }], // src/sgf.mjs deliberately falls back after a failed decode.
    'no-unused-expressions': ['error', { allowTernary: true }], // src/game.mjs uses a ternary as a statement.
    'unicorn/no-useless-spread': 'off', // src/board.mjs copies the listener set before iterating on purpose.
    // `let { a, b } = options` with only some names reassigned.
    'prefer-const': ['error', { destructuring: 'all' }],
  },
  overrides: [
    {
      // The browser checks run inside playwright-cli's run-code, which supplies `page`.
      files: ['test/*.js'],
      globals: { page: 'readonly' },
    },
    {
      files: ['tla/**', 'test/sgf-corpus.mjs'],
      rules: { 'no-console': 'off' }, // Command-line scripts that print their results.
    },
    {
      // test/types.mts only has to compile; its values exist to be type-checked, not used.
      files: ['test/types.mts'],
      rules: {
        'no-unused-vars': 'off',
        'no-unused-expressions': 'off',
        'no-empty': 'off',
        'import/no-namespace': 'off',
        'typescript/consistent-type-imports': 'off',
        'import/consistent-type-specifier-style': 'off',
      },
    },
    {
      // Type-only imports in declaration files use import('...') types.
      files: ['**/*.d.mts'],
      rules: { 'typescript/consistent-type-imports': 'off' },
    },
  ],
};
