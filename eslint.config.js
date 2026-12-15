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
    // 防膨胀护栏：服务层、页面组件、路由页与共享 UI 组件超过 550 有效行即告警
    files: [
      'src/features/**/service*.ts',
      'src/features/**/service/**/*.ts',
      'src/features/**/components/*.tsx',
      'app/**/*.tsx',
      'src/shared/ui/*.tsx',
    ],
    rules: {
      'max-lines': ['warn', { max: 550, skipBlankLines: true, skipComments: true }],
    },
  },
]);
