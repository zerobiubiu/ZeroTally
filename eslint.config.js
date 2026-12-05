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
  {
    // 防膨胀护栏：服务层与页面组件再次变大时先给软告警，不阻断 CI
    files: [
      'src/features/**/service*.ts',
      'src/features/**/service/**/*.ts',
      'src/features/**/components/*.tsx',
    ],
    rules: {
      'max-lines': ['warn', { max: 550, skipBlankLines: true, skipComments: true }],
    },
  },
]);
