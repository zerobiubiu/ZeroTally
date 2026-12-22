import {
  countInclusiveDaysBetween,
  getDaysInYear,
  getTodayIsoDate,
  shiftMonthKey,
} from '../../shared/date/date';
import { toCategoryLineIcon } from '../../shared/ui/brand-icons';
import { ledgerAmountCents, ledgerKind, ledgerNativeAmountCents } from '../transactions/rules';
import type { MonthlySummary, TransactionListItem } from '../transactions/types';
import type {
  AccountBreakdownItem,
  AnalyticsKind,
  AnalyticsTrendPoint,
  CategoryBreakdownItem,
  MetricDelta,
  MonthlyTrendPoint,
  PeriodComparisonSnapshot,
  PeriodHighlights,
  SubcategoryBreakdownItem,
  TopTransactionItem,
} from './types';

// 超额退款产生的负项保留金额和笔数，构成占比只在同层正项之间分配。
function positiveTotal(entries: readonly { totalCents: number }[]): number {
  return entries.reduce((sum, entry) => sum + Math.max(0, entry.totalCents), 0);
}

function roundPercent(part: number, total: number): number {
  return part > 0 && total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}

function averageCents(total: number, count: number): number {
  if (!count) return 0;
  const rounded = Math.round(Math.abs(total) / count);
  return total < 0 && rounded > 0 ? -rounded : rounded;
}

function categoryLabel(item: TransactionListItem, name: string | null): string {
  const label = name ?? '未分类';
  return item.type === 'refund' ? `退款 · ${label}` : label;
}

interface MutableSubcategoryEntry {
  categoryId: string;
  name: string;
  icon: string;
  totalCents: number;
  count: number;
  isDirectParent: boolean;
}

interface MutableCategoryEntry {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  totalCents: number;
  count: number;
  childMap: Map<string, MutableSubcategoryEntry>;
}

/**
 * 二级分类并入一级，保留下钻所需的原分类 ID。退款计入收入时，只在名称上标明退款。
 */
export function buildCategoryBreakdown(
  items: readonly TransactionListItem[],
  kind: AnalyticsKind,
  accountId?: string,
  amountMode: 'base' | 'native' = 'base'
): CategoryBreakdownItem[] {
  const map = new Map<string, MutableCategoryEntry>();

  for (const item of items) {
    if ((accountId !== undefined && item.accountId !== accountId) || ledgerKind(item) !== kind) {
      continue;
    }

    const isChild = item.categoryParentId !== null;
    const key = (isChild ? item.categoryParentId : item.categoryId) ?? 'uncategorized';
    const delta =
      amountMode === 'native'
        ? kind === 'expense'
          ? ledgerNativeAmountCents(item)
          : item.amountCents
        : ledgerAmountCents(item);
    let entry = map.get(key);
    if (!entry) {
      entry = {
        categoryId: key,
        name: categoryLabel(item, isChild ? item.categoryParentName : item.categoryName),
        icon: toCategoryLineIcon(
          (isChild ? item.categoryParentIcon : item.categoryIcon) ?? 'pricetag-outline'
        ),
        color: (isChild ? item.categoryParentColor : item.categoryColor) ?? '#5C6479',
        totalCents: 0,
        count: 0,
        childMap: new Map(),
      };
      map.set(key, entry);
    }
    entry.totalCents += delta;
    entry.count += 1;

    const subKey = isChild ? (item.categoryId ?? 'uncategorized') : `__direct__:${key}`;
    const prevSub = entry.childMap.get(subKey);
    if (prevSub) {
      prevSub.totalCents += delta;
      prevSub.count += 1;
    } else {
      entry.childMap.set(subKey, {
        categoryId: isChild ? (item.categoryId ?? key) : key,
        name: isChild ? categoryLabel(item, item.categoryName) : '未细分',
        icon: isChild ? toCategoryLineIcon(item.categoryIcon ?? entry.icon) : entry.icon,
        totalCents: delta,
        count: 1,
        isDirectParent: !isChild,
      });
    }
  }

  const entries = Array.from(map.values());
  const grandTotal = positiveTotal(entries);

  return entries
    .sort((a, b) => b.totalCents - a.totalCents)
    .map((entry) => {
      const subs = Array.from(entry.childMap.values());
      let children: SubcategoryBreakdownItem[] = [];
      if (subs.some((sub) => !sub.isDirectParent)) {
        const subTotal = positiveTotal(subs);
        children = subs
          .sort((a, b) => b.totalCents - a.totalCents)
          .map((sub) => ({
            categoryId: sub.categoryId,
            name: sub.name,
            icon: sub.icon,
            totalCents: sub.totalCents,
            count: sub.count,
            percentage: roundPercent(sub.totalCents, subTotal),
            ...(sub.isDirectParent ? { isDirectParent: true } : {}),
          }));
      }

      return {
        categoryId: entry.categoryId,
        name: entry.name,
        icon: entry.icon,
        color: entry.color,
        totalCents: entry.totalCents,
        count: entry.count,
        percentage: roundPercent(entry.totalCents, grandTotal),
        children,
      };
    });
}

/**
 * 计算单项金额相对基期的增减额与变化百分比（基期 <= 0 返回 null 避免除以零）。
 */
export function computeMetricDelta(currentCents: number, previousCents: number): MetricDelta {
  const deltaCents = currentCents - previousCents;
  if (previousCents <= 0) {
    return { deltaCents, changePercent: null };
  }
  const changePercent = Math.round((deltaCents / previousCents) * 1000) / 10;
  return { deltaCents, changePercent };
}

/**
 * 构建周期环比 / 同比快照。
 */
export function buildPeriodComparisonSnapshot(
  label: string,
  current: Pick<MonthlySummary, 'expenseCents' | 'incomeCents'>,
  previous: Pick<MonthlySummary, 'expenseCents' | 'incomeCents' | 'balanceCents'>
): PeriodComparisonSnapshot {
  return {
    label,
    expenseCents: previous.expenseCents,
    incomeCents: previous.incomeCents,
    balanceCents: previous.balanceCents,
    expenseDelta: computeMetricDelta(current.expenseCents, previous.expenseCents),
    incomeDelta: computeMetricDelta(current.incomeCents, previous.incomeCents),
  };
}

/**
 * 计算周期消费节奏洞察（消费活跃天数、峰值消费日、单笔均价）。
 */
export function buildPeriodHighlights(items: readonly TransactionListItem[]): PeriodHighlights {
  const dailyExpenseMap = new Map<string, number>();
  let expenseTxCount = 0;
  let netExpenseCents = 0;

  for (const item of items) {
    if (ledgerKind(item) !== 'expense') continue;
    const cents = ledgerAmountCents(item);
    dailyExpenseMap.set(item.occurredOn, (dailyExpenseMap.get(item.occurredOn) ?? 0) + cents);
    expenseTxCount += 1;
    netExpenseCents += cents;
  }

  let activeExpenseDays = 0;
  let peakExpenseDay: { occurredOn: string; totalCents: number } | null = null;
  for (const [occurredOn, totalCents] of dailyExpenseMap.entries()) {
    if (totalCents <= 0) {
      continue;
    }
    activeExpenseDays += 1;
    if (
      !peakExpenseDay ||
      totalCents > peakExpenseDay.totalCents ||
      (totalCents === peakExpenseDay.totalCents && occurredOn > peakExpenseDay.occurredOn)
    ) {
      peakExpenseDay = { occurredOn, totalCents };
    }
  }

  return {
    activeExpenseDays,
    peakExpenseDay,
    avgExpensePerTxCents: averageCents(netExpenseCents, expenseTxCount),
  };
}

/**
 * 大额排行只展示正额收支，按统计金额排序，详情仍使用原始流水。
 */
export function buildTopTransactions(
  items: readonly TransactionListItem[],
  kind: AnalyticsKind,
  limit = 5
): TopTransactionItem[] {
  const candidates: TopTransactionItem[] = [];
  for (const item of items) {
    if (ledgerKind(item) !== kind) {
      continue;
    }
    const effectiveCents = ledgerAmountCents(item);
    if (effectiveCents <= 0) {
      continue;
    }
    candidates.push({ transaction: item, effectiveCents });
  }

  return candidates
    .sort((a, b) => {
      if (b.effectiveCents !== a.effectiveCents) {
        return b.effectiveCents - a.effectiveCents;
      }
      return b.transaction.occurredOn.localeCompare(a.transaction.occurredOn);
    })
    .slice(0, Math.max(1, limit));
}

/**
 * 按统计流水所在账户汇总：退款收入归到账账户，冲减支出归原支付账户。
 */
export function buildAccountBreakdown(
  items: readonly TransactionListItem[],
  kind: AnalyticsKind
): AccountBreakdownItem[] {
  const map = new Map<string, Omit<AccountBreakdownItem, 'percentage'>>();

  for (const item of items) {
    if (ledgerKind(item) !== kind) continue;

    const delta = ledgerAmountCents(item);
    const prev = map.get(item.accountId);
    if (prev) {
      prev.totalCents += delta;
      prev.count += 1;
    } else {
      map.set(item.accountId, {
        accountId: item.accountId,
        name: item.accountName,
        totalCents: delta,
        count: 1,
      });
    }
  }

  const entries = Array.from(map.values());
  const grandTotal = positiveTotal(entries);

  return entries
    .sort((a, b) => b.totalCents - a.totalCents)
    .map((entry) => ({
      ...entry,
      percentage: roundPercent(entry.totalCents, grandTotal),
    }));
}

/**
 * 计算日均支出（分）：当前月份按本月已过天数，非当月按整月自然天数。
 */
export function computeDailyAvgExpenseCents(
  expenseCents: number,
  monthKey: string,
  todayIso: string = getTodayIsoDate()
): number {
  if (expenseCents === 0) {
    return 0;
  }
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const daysInMonth = new Date(year, month, 0).getDate();
  const todayMonth = todayIso.slice(0, 7);

  let divisor = daysInMonth;
  if (monthKey === todayMonth) {
    const todayDay = Number(todayIso.slice(8, 10));
    divisor = Math.max(1, Math.min(daysInMonth, todayDay));
  }
  return averageCents(expenseCents, divisor);
}

/**
 * 计算月度结余率（(收入 - 支出) / 收入，保留 1 位小数）；当月无收入返回 null。
 */
export function computeSavingsRatePercent(
  incomeCents: number,
  expenseCents: number
): number | null {
  if (incomeCents <= 0) {
    return null;
  }
  return Math.round(((incomeCents - expenseCents) / incomeCents) * 1000) / 10;
}

/** 日、月、年共用同一收支口径，仅逐日节点记录有效收支笔数。 */
function addToTrend(point: AnalyticsTrendPoint | MonthlyTrendPoint, item: TransactionListItem): void {
  const kind = ledgerKind(item);
  if (!kind) return;
  const cents = ledgerAmountCents(item);
  if (kind === 'expense') {
    point.expenseCents += cents;
  } else {
    point.incomeCents += cents;
  }
  point.balanceCents = point.incomeCents - point.expenseCents;
  if ('transactionCount' in point) {
    point.transactionCount = (point.transactionCount ?? 0) + 1;
  }
}

/**
 * 构建指定月份 1 日至月末的逐日收支趋势。
 */
export function buildMonthDailyTrend(
  monthKey: string,
  items: readonly TransactionListItem[]
): AnalyticsTrendPoint[] {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return [];
  }
  const daysInMonth = new Date(year, month, 0).getDate();
  const map = new Map<string, AnalyticsTrendPoint>();
  const keys: string[] = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${monthKey}-${String(day).padStart(2, '0')}`;
    keys.push(key);
    map.set(key, {
      key,
      label: `${day}日`,
      expenseCents: 0,
      incomeCents: 0,
      balanceCents: 0,
      transactionCount: 0,
    });
  }

  for (const item of items) {
    const point = map.get(item.occurredOn);
    if (!point) {
      continue;
    }
    addToTrend(point, item);
  }

  return keys.map((key) => map.get(key)!);
}

/**
 * 为当月单日看板挑选默认高亮日期：
 * 优先选中「今日」（若在本维度有非零金额），其次选中本维度峰值日，最后回退到本月任意有收支的最近一日。
 */
export function pickDefaultSelectedDayKey(
  points: readonly AnalyticsTrendPoint[],
  kind: AnalyticsKind,
  todayIso: string = getTodayIsoDate()
): string | null {
  const valueOf = (pt: AnalyticsTrendPoint) =>
    kind === 'expense' ? pt.expenseCents : pt.incomeCents;

  const todayPoint = points.find((pt) => pt.key === todayIso);
  if (todayPoint && valueOf(todayPoint) !== 0) {
    return todayPoint.key;
  }

  let peak: AnalyticsTrendPoint | null = null;
  for (const pt of points) {
    const v = valueOf(pt);
    if (v === 0) {
      continue;
    }
    if (!peak || v > valueOf(peak) || (v === valueOf(peak) && pt.key > peak.key)) {
      peak = pt;
    }
  }
  if (peak) {
    return peak.key;
  }

  for (let i = points.length - 1; i >= 0; i -= 1) {
    const pt = points[i]!;
    if ((pt.transactionCount ?? 0) > 0) {
      return pt.key;
    }
  }
  return todayPoint ? todayPoint.key : null;
}

/**
 * 构建以 endMonthKey 结尾的连续 6 个月收支趋势（转账不计入支出/收入）。
 */
export function buildSixMonthTrend(
  endMonthKey: string,
  items: readonly TransactionListItem[]
): MonthlyTrendPoint[] {
  const monthKeys: string[] = [];
  for (let offset = -5; offset <= 0; offset += 1) {
    monthKeys.push(shiftMonthKey(endMonthKey, offset));
  }

  const map = new Map<string, MonthlyTrendPoint>();
  for (const key of monthKeys) {
    const monthNum = Number(key.slice(5, 7));
    map.set(key, {
      monthKey: key,
      label: `${monthNum}月`,
      expenseCents: 0,
      incomeCents: 0,
      balanceCents: 0,
    });
  }

  for (const item of items) {
    const key = item.occurredOn.slice(0, 7);
    const point = map.get(key);
    if (!point) {
      continue;
    }
    addToTrend(point, item);
  }

  return monthKeys.map((key) => map.get(key)!);
}

/**
 * 计算年度日均支出（分）：当年按 1 月 1 日至今日已过天数，非当年按整年天数。
 */
export function computeYearDailyAvgExpenseCents(
  expenseCents: number,
  year: number,
  todayIso: string = getTodayIsoDate()
): number {
  if (expenseCents === 0) {
    return 0;
  }
  const todayYear = Number(todayIso.slice(0, 4));
  const divisor =
    year === todayYear
      ? countInclusiveDaysBetween(`${year}-01-01`, todayIso)
      : getDaysInYear(year);
  return averageCents(expenseCents, Math.max(1, divisor));
}

/**
 * 计算全周期日均支出（分）：按最早交易日至最晚交易日/今日中较晚者的闭区间天数。
 */
export function computeAllTimeDailyAvgExpenseCents(
  expenseCents: number,
  items: readonly TransactionListItem[],
  todayIso: string = getTodayIsoDate()
): number {
  if (expenseCents === 0 || items.length === 0) {
    return 0;
  }
  let earliest = items[0]!.occurredOn;
  let latest = items[0]!.occurredOn;
  for (const item of items) {
    if (item.occurredOn < earliest) earliest = item.occurredOn;
    if (item.occurredOn > latest) latest = item.occurredOn;
  }
  const endIso = todayIso > latest ? todayIso : latest;
  const divisor = countInclusiveDaysBetween(earliest, endIso);
  return averageCents(expenseCents, divisor);
}

/**
 * 构建指定年份 1 月至 12 月的收支趋势。
 */
export function buildYearMonthlyTrend(
  year: number,
  items: readonly TransactionListItem[]
): AnalyticsTrendPoint[] {
  const map = new Map<string, AnalyticsTrendPoint>();
  const keys: string[] = [];

  for (let m = 1; m <= 12; m += 1) {
    const key = `${year}-${String(m).padStart(2, '0')}`;
    keys.push(key);
    map.set(key, {
      key,
      label: `${m}月`,
      expenseCents: 0,
      incomeCents: 0,
      balanceCents: 0,
    });
  }

  for (const item of items) {
    const key = item.occurredOn.slice(0, 7);
    const point = map.get(key);
    if (!point) {
      continue;
    }
    addToTrend(point, item);
  }

  return keys.map((key) => map.get(key)!);
}

/**
 * 构建全部时间跨度的按年趋势（按升序覆盖所有涉及年份，最多取最近 6 个有记录年份区间）。
 */
export function buildAllYearsTrend(
  items: readonly TransactionListItem[],
  todayIso: string = getTodayIsoDate()
): AnalyticsTrendPoint[] {
  const yearMap = new Map<number, AnalyticsTrendPoint>();

  for (const item of items) {
    const year = Number(item.occurredOn.slice(0, 4));
    if (!Number.isFinite(year)) {
      continue;
    }
    let point = yearMap.get(year);
    if (!point) {
      point = {
        key: String(year),
        label: `${year}年`,
        expenseCents: 0,
        incomeCents: 0,
        balanceCents: 0,
      };
      yearMap.set(year, point);
    }
    addToTrend(point, item);
  }

  if (yearMap.size === 0) {
    const currentYear = Number(todayIso.slice(0, 4));
    return [
      {
        key: String(currentYear),
        label: `${currentYear}年`,
        expenseCents: 0,
        incomeCents: 0,
        balanceCents: 0,
      },
    ];
  }

  return Array.from(yearMap.entries())
    .sort((a, b) => a[0] - b[0])
    .slice(-6)
    .map(([, pt]) => pt);
}
