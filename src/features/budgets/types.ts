/**
 * 可选预算管理领域类型定义（默认关闭，仅作为补充能力在设置中按需启用）
 */

export type BudgetStatus = 'safe' | 'warning' | 'exceeded';

/** 某个月份生效的预算方案快照（用于跨月复盘，不受后续修改影响） */
export interface MonthlyBudgetPlan {
  monthlyTotalCents: number;
  warningPercent: number;
  /** 一级支出分类月预算（rootCategoryId -> cents） */
  categoryBudgetsCents: Record<string, number>;
  /** 二级支出分类月预算（childCategoryId -> cents） */
  subCategoryBudgetsCents: Record<string, number>;
}

export interface BudgetConfig {
  /** 总开关：关闭时主界面零任何预算视觉元素 */
  enabled: boolean;
  /** 月度总预算（分；0 表示未设总预算） */
  monthlyTotalCents: number;
  /** 一级支出分类月度预算映射（rootCategoryId -> cents） */
  categoryBudgetsCents: Record<string, number>;
  /** 二级支出分类月度预算映射（childCategoryId -> cents） */
  subCategoryBudgetsCents: Record<string, number>;
  /** 预警百分比阈值（默认 80%） */
  warningPercent: number;
  /** 按月份保存的历史预算快照（YYYY-MM -> 方案），最多保留最近 24 个月 */
  monthlyPlans: Record<string, MonthlyBudgetPlan>;
}

export interface BudgetProgress {
  budgetCents: number;
  spentCents: number;
  /** 剩余预算（正数表示剩余，负数表示超支金额） */
  remainingCents: number;
  /** 已用比例（0~100+，保留整数百分比便于进度展示） */
  usedPercent: number;
  status: BudgetStatus;
}

export interface DailyBudgetAllowance {
  /** 当前剩余预算（负数表示已超支） */
  remainingCents: number;
  /** 本月剩余天数（含今天） */
  daysLeft: number;
  /** 今日可继续使用的金额（已超支为 0） */
  dailyAvailableCents: number;
}

export interface CategoryBudgetItem {
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  budgetCents: number;
  spentCents: number;
  progress: BudgetProgress | null;
}
