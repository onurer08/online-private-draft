export default [
  {
    ignores: ['out/**', 'release/**', 'node_modules/**', 'src/**', 'tests/**', 'scripts/**'],
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
    },
  },
];
