import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // src/legacy is the pre-2B UI, kept only until every screen is replaced
  { ignores: ['dist', 'src/legacy'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  {
    // UI primitives export variants/helpers next to components by design
    files: [
      'src/components/ui/**/*.tsx',
      'src/lib/**/*.tsx',
      'src/features/**/*context.tsx',
      'src/app/router.tsx',
    ],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
);
