import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import pluginImport from 'eslint-plugin-import';
import pluginNode from 'eslint-plugin-node';
import pluginSecurity from 'eslint-plugin-security';

export default [
  js.configs.recommended,
  pluginSecurity.configs.recommended,
  {
    ignores: ['node_modules/', 'dist/', 'coverage/', 'pnpm-lock.yaml', '.pnpm-store/'],
  },
  {
    files: [
      'src/**/*.js',
      'eslint.config.js',
      'commitlint.config.js',
      'vitest.config.js',
      'vitest.config.integration.js',
    ],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        console: 'readonly',
        process: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        Buffer: 'readonly',
      },
    },
    plugins: {
      import: pluginImport,
      node: pluginNode,
    },
    rules: {
      'no-console': 'warn',
      'no-unused-vars': 'error',
      'import/order': 'off',
      'security/detect-object-injection': 'warn',
    },
  },
  {
    files: [
      'src/infrastructure/config/sequelize.config.js',
      'src/infrastructure/config/sequelize.config.cjs',
      'src/infrastructure/persistence/migrations/**/*.js',
      'src/infrastructure/persistence/seeders/**/*.js',
    ],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        require: 'readonly',
        module: 'readonly',
        exports: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        process: 'readonly',
        console: 'readonly',
      },
    },
    rules: {
      'no-console': 'off',
      'no-unused-vars': 'off',
    },
  },
  {
    files: ['scripts/create-admin.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        console: 'readonly',
        process: 'readonly',
      },
    },
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: ['performance/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        __ENV: 'readonly',
        console: 'readonly',
      },
    },
    rules: {
      'no-console': 'off',
      'no-unused-vars': 'error',
    },
  },
  prettierConfig,
];
