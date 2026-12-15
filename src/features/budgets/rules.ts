import { MAX_AMOUNT_CENTS } from '../../shared/money/money';
import type {
  BudgetConfig,
  BudgetProgress,
  BudgetStatus,
  DailyBudgetAllowance,
  MonthlyBudgetPlan,
} from './types';

export const BUDGET_CONFIG_SETTING_KEY = 'budget_config_v1';
const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_HISTORY_MONTHS = 24;
const MAX_CATEGORY_ENTRIES = 2_000;

export const DEFAULT_BUDGET_CONFIG: BudgetConfig = {
  enabled: false,
  monthlyTotalCents: 0,
  categoryBudgetsCents: {},
  subCategoryBudgetsCents: {},
  warningPercent: 80,
  monthlyPlans: {},
};

function normalizeBudgetCents(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.trunc(value);
  if (rounded <= 0 || rounded > MAX_AMOUNT_CENTS) {
    return 0;
  }
  return rounded;
}

function normalizeBudgetMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, number> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = key.trim();
    const cents = normalizeBudgetCents(value);
    if (!id || id.length > 128 || cents <= 0) continue;
    out[id] = cents;
    count += 1;
    if (count >= MAX_CATEGORY_ENTRIES) break;
  }
  return out;
}

function normalizeWarningPercent(raw: unknown): number {
  const value = typeof raw === 'number' ? Math.trunc(raw) : 80;
  return value >= 50 && value <= 95 ? value : 80;
}

function normalizeMonthlyPlans(raw: unknown): Record<string, MonthlyBudgetPlan> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const plans: Record<string, MonthlyBudgetPlan> = {};
  for (const [monthKey, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!MONTH_KEY_PATTERN.test(monthKey) || !value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const obj = value as Record<string, unknown>;
    plans[monthKey] = {
      monthlyTotalCents: normalizeBudgetCents(obj.monthlyTotalCents),
      warningPercent: normalizeWarningPercent(obj.warningPercent),
      categoryBudgetsCents: normalizeBudgetMap(obj.categoryBudgetsCents),
      subCategoryBudgetsCents: normalizeBudgetMap(obj.subCategoryBudgetsCents),
    };
  }
  const latestKeys = Object.keys(plans).sort().reverse().slice(0, MAX_HISTORY_MONTHS);
  const trimmed: Record<string, MonthlyBudgetPlan> = {};
  for (const key of latestKeys) {
    trimmed[key] = plans[key]!;
  }
  return trimmed;
}

/** 安全解析持久化预算配置；损坏时回退默认关闭态，过滤非法金额与未知月份键 */
export function parseBudgetConfig(raw: string | null): BudgetConfig {
  if (!raw) {
    return {
      ...DEFAULT_BUDGET_CONFIG,
      categoryBudgetsCents: {},
      subCategoryBudgetsCents: {},
      monthlyPlans: {},
    };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('invalid');
    }
    return {
      enabled: Boolean(parsed.enabled),
      monthlyTotalCents: normalizeBudgetCents(parsed.monthlyTotalCents),
      categoryBudgetsCents: normalizeBudgetMap(parsed.categoryBudgetsCents),
      subCategoryBudgetsCents: normalizeBudgetMap(parsed.subCategoryBudgetsCents),
      warningPercent: normalizeWarningPercent(parsed.warningPercent),
      monthlyPlans: normalizeMonthlyPlans(parsed.monthlyPlans),
    };
  } catch {
    return {
      ...DEFAULT_BUDGET_CONFIG,
      categoryBudgetsCents: {},
      subCategoryBudgetsCents: {},
      monthlyPlans: {},
    };
  }
}

/** 将当前预算限额写入本月历史快照（只保留最近 24 个月，旧快照不被新配置改写）。 */
export function withBudgetMonthSnapshot(config: BudgetConfig, monthKey: string): BudgetConfig {
  if (!MONTH_KEY_PATTERN.test(monthKey)) return config;
  const snapshot: MonthlyBudgetPlan = {
    monthlyTotalCents: normalizeBudgetCents(config.monthlyTotalCents),
    warningPercent: normalizeWarningPercent(config.warningPercent),
    categoryBudgetsCents: normalizeBudgetMap(config.categoryBudgetsCents),
    subCategoryBudgetsCents: normalizeBudgetMap(config.subCategoryBudgetsCents),
  };
  const monthKeys = Array.from(new Set([...Object.keys(config.monthlyPlans), monthKey]))
    .sort()
    .reverse()
    .slice(0, MAX_HISTORY_MONTHS);
  const monthlyPlans: Record<string, MonthlyBudgetPlan> = {};
  for (const key of monthKeys) {
    monthlyPlans[key] = key === monthKey ? snapshot : config.monthlyPlans[key]!;
  }
  return { ...config, monthlyPlans };
}

/**
 * 计算指定时刻（仅当前月份）的剩余日均可用金额：
 * 剩余天数含今天；已超支时每日可用为 0，剩余预算保留负数便于提示。
 */
export function computeDailyBudgetAllowance(params: {
  budgetCents: number;
  spentCents: number;
  monthKey: string;
  todayIso: string;
}): DailyBudgetAllowance | null {
  const budget = normalizeBudgetCents(params.budgetCents);
  if (budget <= 0) return null;
  if (!MONTH_KEY_PATTERN.test(params.monthKey) || params.monthKey !== params.todayIso.slice(0, 7)) {
    return null;
  }
  const year = Number(params.todayIso.slice(0, 4));
  const month = Number(params.todayIso.slice(5, 7));
  const day = Number(params.todayIso.slice(8, 10));
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) || day < 1) {
    return null;
  }
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  const daysLeft = daysInMonth - day + 1;
  const spent = Number.isFinite(params.spentCents) ? Math.max(0, params.spentCents) : 0;
  const remainingCents = budget - spent;
  return {
    remainingCents,
    daysLeft,
    dailyAvailableCents: Math.floor(Math.max(0, remainingCents) / daysLeft),
  };
}

/**
 * 计算单项预算执行进度（支持退款抵扣后净支出 <= 0 的边界情况）。
 */
export function computeBudgetProgress(params: {
  budgetCents: number;
  spentCents: number;
  warningPercent?: number;
}): BudgetProgress | null {
  if (params.budgetCents <= 0) {
    return null;
  }
  const effectiveSpent = Math.max(0, params.spentCents);
  const remainingCents = params.budgetCents - effectiveSpent;
  const usedPercent = Math.round((effectiveSpent / params.budgetCents) * 100);
  const warn = params.warningPercent ?? 80;

  let status: BudgetStatus = 'safe';
  if (effectiveSpent > params.budgetCents) {
    status = 'exceeded';
  } else if (usedPercent >= warn) {
    status = 'warning';
  }

  return {
    budgetCents: params.budgetCents,
    spentCents: effectiveSpent,
    remainingCents,
    usedPercent,
    status,
  };
}
