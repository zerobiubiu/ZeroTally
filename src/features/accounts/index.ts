/**
 * 账户 Feature 公共 API（跨 feature 唯一推荐入口）。
 *
 * 允许跨 feature 使用：领域类型（types）、账户用例（service）、账户规则（rules/index.ts 聚合 9 个规则模块）。
 * 内部实现（components、repository、usage-query、各交互/排序规则细节）仅供本 feature 使用。
 */
export * from './types';
export * from './service';
export * from './rules';
export * from './reconciliation';
