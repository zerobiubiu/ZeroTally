/**
 * 快捷记账一键模板领域类型
 */
import type { CurrencyCode } from '../../shared/currency/currency';

export type QuickRecordType = 'expense' | 'income';

export interface QuickTemplate {
  id: string;
  name: string;
  type: QuickRecordType;
  /** 固定金额（正整数，单位：分） */
  amountCents: number;
  categoryId: string;
  accountId: string;
  note: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** 附带分类图标/颜色与账户名称的快捷按钮展示项（支持自定义模板与历史高频推荐统一渲染） */
export interface QuickRecordButtonItem {
  id: string;
  /** template：自定义常驻模板；recommended：近 30 天加权高频推荐；suggested：无高频时的冷启动推荐模板 */
  source: 'template' | 'recommended' | 'suggested';
  name: string;
  type: QuickRecordType;
  amountCents: number;
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  accountId: string;
  accountName: string;
  /** 账户结算货币（模板/推荐金额的最小货币单位对应币种） */
  currency?: CurrencyCode;
  note: string;
}

/**
 * 常用推荐聚合候选：同一四元组模式在推荐窗口内的频次分布与最近使用日期。
 * - usageCount：窗口内总次数；
 * - recentCount：近 7 天（含今天）次数；
 * - midCount：8–14 天前次数；
 * - lastOccurredOn：最近一次发生日期（occurred_on，非录入时间）。
 */
export interface QuickRecommendationCandidate {
  item: QuickRecordButtonItem;
  usageCount: number;
  recentCount: number;
  midCount: number;
  lastOccurredOn: string;
}

export interface CreateQuickTemplateInput {
  name: string;
  type: QuickRecordType;
  amountCents: number;
  categoryId: string;
  accountId: string;
  note?: string;
}

export type UpdateQuickTemplateInput = CreateQuickTemplateInput;
