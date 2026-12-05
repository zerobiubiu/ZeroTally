const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'node_modules/**',
      '.expo/**',
      '.c/**',
      '.temp/**',
      '.test-artifacts/**',
      'dist/**',
      'android/**',
      'ios/**',
      'coverage/**',
    ],
  },
]);
