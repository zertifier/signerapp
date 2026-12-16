import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // Build outputs and generated or vendored trees (test/ui/.out is the UI tests' SSR build,
  // contracts/lib the vendored OpenZeppelin of the Foundry project).
  globalIgnores(['dist', 'test/harness/run', 'test/harness/run-signerapp', 'test/ui/.out', 'contracts/lib', 'contracts/out', 'contracts/cache']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      // `import React` stays in every component (the files predate the automatic JSX runtime), and
      // `catch (e) {}` with an unused or empty catch is how the HEAD services ignore a parse failure.
      'no-unused-vars': ['error', { varsIgnorePattern: '^React$', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    // Tests and their SSR helpers run in Node and export helpers, not components.
    files: ['test/**/*.{js,jsx}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
])
