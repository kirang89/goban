import cloudflare from '@cloudflare/oxlint-config';

// Extends @cloudflare/oxlint-config (which builds on @nkzw/oxlint-config), pinned in package.json.
// All of its rules are on except one, below. Where code breaks a rule on purpose, the line says why
// with an oxlint-disable-next-line comment. The type-aware typescript/* rules stay off
// (typeAware: false): they need the tsrs backend, and `just typecheck` already runs tsc with checkJs.
/** @type {import('oxlint').OxlintConfig} */
export default {
  extends: [cloudflare],
  env: { browser: true, node: true, es2024: true },
  ignorePatterns: ['**/node_modules/**', 'verify/.lake/**', 'tla/traces/**', '_site/**', 'docs/.vitepress/cache/**', 'docs/.vitepress/dist/**'],
  options: { typeAware: false },
  rules: {
    // 'utf-8' is the label TextDecoder reports and SGF files carry in CA[]: the rule's 'utf8' would
    // make those comparisons fail and change what saveSgf writes, so it can't be followed here.
    'unicorn/text-encoding-identifier-case': 'off',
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
