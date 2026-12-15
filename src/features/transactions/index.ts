/**
 * 交易 Feature 公共 API（跨 feature 唯一推荐入口）。
 *
 * 允许跨 feature 使用：领域类型（types）、事务用例（service barrel）、纯规则（rules）。
 * 内部实现（components、repository、pagination-rules、amount-expression、batch-rules、
 * 行交互 Hook 等）仅供本 feature 使用，跨 feature 请勿直接引用。
 */
export * from './types';
export * from './service';
export * from './rules';
export type { TransactionPressMenuControls, TransactionPressMenuState } from './row-actions-rules';
