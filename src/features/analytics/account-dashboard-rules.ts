/**
 * 单账户统计看板纯规则（只读聚合口径，零 SQL、零副作用）：
 * - 账户资金流水视角（流入、流出恒非负，避免跨期/异户退款造成负流出或柱图消失）：
 *   流入 = 收入 + 转入 + 退款入账 + 收到还款 + 正向调账（期初/平账/利息调增）；
 *   流出 = 支出 + 转出 + 转出还款（手续费作为独立支出流水自然计入）+ 负向调账（期初/平账/利息调减）；
 *   净流水 = 流入 − 流出（与账户真实余额变动数学一致；旧版升级前未入流水的存量余额变动不回溯）。
 * - 支出分类构成复用 buildCategoryBreakdown 权威口径（二级并入一级、退款抵扣、正净额占比；调账不计入消费分类）。
 */
import { shiftIsoDate, shiftMonthKey } from '../../shared/date/date';
import type { TransactionListItem } from '../transactions/types';
import { buildCategoryBreakdown } from './rules';
import type { CategoryBreakdownItem } from './types';

/** 近 N 天趋势的窗口天数 */
export const ACCOUNT_DASHBOARD_DAILY_DAYS = 30;
/** 近 N 月趋势与月度收支对照的窗口月数 */
export const ACCOUNT_DASHBOARD_MONTHLY_MONTHS = 12;
/** 支出分类构成默认展示条数 */
export const ACCOUNT_DASHBOARD_TOP_CATEGORY_LIMIT = 5;

export interface AccountDashboardFlowTotals {
  /** 累计流入（分）：收入 + 转入 + 退款入账 + 收到的还款 */
  inflowCents: number;
  /** 累计流出（分）：支出 + 转出 + 转出还款（手续费为普通支出流水，自然计入） */
  outflowCents: number;
  /** 净流水（分）= 流入 − 流出（不含平账 / 初始余额） */
  netCents: number;
  /** 关联流水总笔数 */
  count: number;
}

export interface AccountDashboardFlowPoint {
  /** 日窗口为 YYYY-MM-DD，月窗口为 YYYY-MM */
  key: string;
  label: string;
  inflowCents: number;
  outflowCents: number;
}

export interface AccountDashboardCategoryShare {
  categoryId: string;
  name: string;
  icon: string;
  totalCents: number;
  count: number;
  /** 占本账户支出净额合计的百分比（保留 1 位小数） */
  percentage: number;
}

export interface AccountDashboardReport {
  totals: AccountDashboardFlowTotals;
  /** 近 30 天逐日流入 / 流出（升序，含今日） */
  dailyPoints: AccountDashboardFlowPoint[];
  /** 近 12 月逐月流入 / 流出（升序，含本月） */
  monthlyPoints: AccountDashboardFlowPoint[];
  /** 本账户支出按一级分类净额降序 Top N 占比 */
  expenseCategories: AccountDashboardCategoryShare[];
}

/** 单笔流水对本账户的流入 / 流出贡献（分），与本账户无关返回 null */
export function computeAccountFlowContribution(
  item: Pick<TransactionListItem, 'type' | 'amountCents' | 'accountId' | 'toAccountId'> & {
    adjustmentDeltaCents?: number | null;
  },
  accountId: string
): { inflowCents: number; outflowCents: number } | null {
  if (item.type === 'expense' && item.accountId === accountId) {
    return { inflowCents: 0, outflowCents: item.amountCents };
  }
  if (item.type === 'income' && item.accountId === accountId) {
    return { inflowCents: item.amountCents, outflowCents: 0 };
  }
  if (item.type === 'refund' && item.accountId === accountId) {
    return { inflowCents: item.amountCents, outflowCents: 0 };
  }
  if (item.type === 'transfer') {
    if (item.accountId === accountId) {
      return { inflowCents: 0, outflowCents: item.amountCents };
    }
    if (item.toAccountId === accountId) {
      return { inflowCents: item.amountCents, outflowCents: 0 };
    }
    return null;
  }
  if (item.type === 'repayment') {
    // 负债账户视角：收到还款欠款减少计流入；资产账户视角：转出还款计流出
    if (item.accountId === accountId) {
      return { inflowCents: item.amountCents, outflowCents: 0 };
    }
    if (item.toAccountId === accountId) {
      return { inflowCents: 0, outflowCents: item.amountCents };
    }
    return null;
  }
  if (item.type === 'adjustment' && item.accountId === accountId) {
    const delta = item.adjustmentDeltaCents;
    if (typeof delta !== 'number' || delta === 0) {
      return null;
    }
    return delta > 0
      ? { inflowCents: delta, outflowCents: 0 }
      : { inflowCents: 0, outflowCents: Math.abs(delta) };
  }
  return null;
}

/** 全量关联流水的累计流入 / 流出 / 净流水 / 笔数（transactions 需已按账户过滤） */
export function computeAccountFlowTotals(
  items: readonly TransactionListItem[],
  accountId: string
): AccountDashboardFlowTotals {
  let inflowCents = 0;
  let outflowCents = 0;
  for (const item of items) {
    const flow = computeAccountFlowContribution(item, accountId);
    if (!flow) {
      continue;
    }
    inflowCents += flow.inflowCents;
    outflowCents += flow.outflowCents;
  }
  return {
    inflowCents,
    outflowCents,
    netCents: inflowCents - outflowCents,
    count: items.length,
  };
}

function emptyPointMap(
  keys: readonly string[],
  makeLabel: (key: string) => string
): Map<string, AccountDashboardFlowPoint> {
  const map = new Map<string, AccountDashboardFlowPoint>();
  for (const key of keys) {
    map.set(key, { key, label: makeLabel(key), inflowCents: 0, outflowCents: 0 });
  }
  return map;
}

function accumulatePoints(
  map: Map<string, AccountDashboardFlowPoint>,
  items: readonly TransactionListItem[],
  accountId: string,
  keyOf: (occurredOn: string) => string
): void {
  for (const item of items) {
    const point = map.get(keyOf(item.occurredOn));
    if (!point) {
      continue;
    }
    const flow = computeAccountFlowContribution(item, accountId);
    if (!flow) {
      continue;
    }
    point.inflowCents += flow.inflowCents;
    point.outflowCents += flow.outflowCents;
  }
}

/** 构建以 endIso（含）结尾的近 days 天逐日流入 / 流出（升序，无流水日补零） */
export function buildAccountDailyFlowTrend(
  items: readonly TransactionListItem[],
  accountId: string,
  endIso: string,
  days: number
): AccountDashboardFlowPoint[] {
  const keys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    keys.push(shiftIsoDate(endIso, -offset));
  }
  const map = emptyPointMap(keys, (key) => `${Number(key.slice(8, 10))}日`);
  accumulatePoints(map, items, accountId, (occurredOn) => occurredOn);
  return keys.map((key) => map.get(key)!);
}

/** 构建以 endMonthKey（含）结尾的近 months 个月逐月流入 / 流出（升序，无流水月补零） */
export function buildAccountMonthlyFlowTrend(
  items: readonly TransactionListItem[],
  accountId: string,
  endMonthKey: string,
  months: number
): AccountDashboardFlowPoint[] {
  const keys: string[] = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    keys.push(shiftMonthKey(endMonthKey, -offset));
  }
  const map = emptyPointMap(keys, (key) => `${Number(key.slice(5, 7))}月`);
  accumulatePoints(map, items, accountId, (occurredOn) => occurredOn.slice(0, 7));
  return keys.map((key) => map.get(key)!);
}

/** 本账户支出按一级分类聚合 Top N（复用权威分类口径：二级并入一级、退款抵扣、正净额降序与占比） */
export function buildAccountExpenseCategoryShares(
  items: readonly TransactionListItem[],
  accountId: string,
  limit: number
): AccountDashboardCategoryShare[] {
  const expenseItems = items.filter(
    (item) =>
      item.accountId === accountId && (item.type === 'expense' || item.type === 'refund')
  );
  return buildCategoryBreakdown(expenseItems, 'expense')
    .slice(0, limit)
    .map((entry: CategoryBreakdownItem) => ({
      categoryId: entry.categoryId,
      name: entry.name,
      icon: entry.icon,
      totalCents: entry.totalCents,
      count: entry.count,
      percentage: entry.percentage,
    }));
}

/** 组装单账户看板完整报告（纯函数；窗口常量统一收口，页面零口径散落） */
export function buildAccountDashboardReport(
  items: readonly TransactionListItem[],
  accountId: string,
  todayIso: string
): AccountDashboardReport {
  return {
    totals: computeAccountFlowTotals(items, accountId),
    dailyPoints: buildAccountDailyFlowTrend(items, accountId, todayIso, ACCOUNT_DASHBOARD_DAILY_DAYS),
    monthlyPoints: buildAccountMonthlyFlowTrend(
      items,
      accountId,
      todayIso.slice(0, 7),
      ACCOUNT_DASHBOARD_MONTHLY_MONTHS
    ),
    expenseCategories: buildAccountExpenseCategoryShares(
      items,
      accountId,
      ACCOUNT_DASHBOARD_TOP_CATEGORY_LIMIT
    ),
  };
}