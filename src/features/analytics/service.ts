import type { SqlExecutor } from '../../db/types';
import { findAllAccounts, findAccountById } from '../accounts/repository';
import {
  getMonthDateRange,
  getTodayIsoDate,
  getYearDateRange,
  shiftMonthKey,
} from '../../shared/date/date';
import type { Account } from '../accounts/types';
import {
  findAllTransactionsForExport,
  findTransactionsByDateRange,
  summarizeTransactionsByDateRange,
} from '../transactions/repository';
import { computeMonthlySummary } from '../transactions/rules';
import type { AdjustmentKind, TransactionListItem } from '../transactions/types';
import {
  buildAccountBreakdown,
  buildAllYearsTrend,
  buildCategoryBreakdown,
  buildMonthDailyTrend,
  buildPeriodComparisonSnapshot,
  buildPeriodHighlights,
  buildSixMonthTrend,
  buildTopTransactions,
  buildYearMonthlyTrend,
  computeAllTimeDailyAvgExpenseCents,
  computeDailyAvgExpenseCents,
  computeSavingsRatePercent,
  computeYearDailyAvgExpenseCents,
} from './rules';
import {
  buildAccountDashboardReport,
  type AccountDashboardReport,
} from './account-dashboard-rules';
import {
  buildAssetTrendInsights,
  computeAssetTrendSeries,
  type AssetTrendRange,
  type AssetTrendReport,
} from './asset-trend-rules';
import type {
  AnalyticsScope,
  MonthlyAnalyticsReport,
  ScopedAnalyticsReport,
} from './types';

/**
 * 获取指定月份的完整账务分析报告（单次 SQLite 范围查询覆盖 6 个月趋势与当月分类/账户分布）。
 */
export async function getMonthlyAnalytics(
  db: SqlExecutor,
  monthKey: string,
  todayIso: string = getTodayIsoDate()
): Promise<MonthlyAnalyticsReport> {
  const startMonthKey = shiftMonthKey(monthKey, -5);
  const { start } = getMonthDateRange(startMonthKey);
  const { end } = getMonthDateRange(monthKey);

  const sixMonthItems = await findTransactionsByDateRange(db, start, end);
  const monthItems = sixMonthItems.filter((item) => item.occurredOn.startsWith(`${monthKey}-`));
  const summary = computeMonthlySummary(monthItems);

  return {
    monthKey,
    summary,
    dailyAvgExpenseCents: computeDailyAvgExpenseCents(summary.expenseCents, monthKey, todayIso),
    savingsRatePercent: computeSavingsRatePercent(summary.incomeCents, summary.expenseCents),
    expenseByCategory: buildCategoryBreakdown(monthItems, 'expense'),
    incomeByCategory: buildCategoryBreakdown(monthItems, 'income'),
    expenseByAccount: buildAccountBreakdown(monthItems, 'expense'),
    incomeByAccount: buildAccountBreakdown(monthItems, 'income'),
    trend6Months: buildSixMonthTrend(monthKey, sixMonthItems),
    highlights: buildPeriodHighlights(monthItems),
    topExpenses: buildTopTransactions(monthItems, 'expense', 5),
    topIncomes: buildTopTransactions(monthItems, 'income', 5),
  };
}

/**
 * 按「月 / 年 / 全部」三种周期维度生成完整账务分析报告（含环比/同比、二级分类下钻、消费洞察与大额排行）。
 */
export async function getScopedAnalytics(
  db: SqlExecutor,
  params: {
    scope: AnalyticsScope;
    monthKey: string;
    year: number;
    todayIso?: string;
  }
): Promise<ScopedAnalyticsReport> {
  const todayIso = params.todayIso ?? getTodayIsoDate();

  if (params.scope === 'month') {
    const monthRange = getMonthDateRange(params.monthKey);
    const prevMonthKey = shiftMonthKey(params.monthKey, -1);
    const yoyMonthKey = shiftMonthKey(params.monthKey, -12);
    const prevRange = getMonthDateRange(prevMonthKey);
    const yoyRange = getMonthDateRange(yoyMonthKey);

    const [monthItems, prevSummary, yoySummary] = await Promise.all([
      findTransactionsByDateRange(db, monthRange.start, monthRange.end),
      summarizeTransactionsByDateRange(db, prevRange.start, prevRange.end),
      summarizeTransactionsByDateRange(db, yoyRange.start, yoyRange.end),
    ]);
    const summary = computeMonthlySummary(monthItems);

    return {
      scope: 'month',
      periodKey: params.monthKey,
      dateRangeLabel: null,
      summary,
      dailyAvgExpenseCents: computeDailyAvgExpenseCents(
        summary.expenseCents,
        params.monthKey,
        todayIso
      ),
      savingsRatePercent: computeSavingsRatePercent(summary.incomeCents, summary.expenseCents),
      comparison: {
        previous: buildPeriodComparisonSnapshot('环比上月', summary, prevSummary),
        yearOverYear: buildPeriodComparisonSnapshot('同比去年', summary, yoySummary),
      },
      highlights: buildPeriodHighlights(monthItems),
      expenseByCategory: buildCategoryBreakdown(monthItems, 'expense'),
      incomeByCategory: buildCategoryBreakdown(monthItems, 'income'),
      expenseByAccount: buildAccountBreakdown(monthItems, 'expense'),
      incomeByAccount: buildAccountBreakdown(monthItems, 'income'),
      topExpenses: buildTopTransactions(monthItems, 'expense', 5),
      topIncomes: buildTopTransactions(monthItems, 'income', 5),
      trendTitle: '本月单日分析',
      trendGranularity: 'day',
      trendPoints: buildMonthDailyTrend(params.monthKey, monthItems),
    };
  }

  if (params.scope === 'year') {
    const { start, end } = getYearDateRange(params.year);
    const prevYearRange = getYearDateRange(params.year - 1);
    const [yearItems, prevYearSummary] = await Promise.all([
      findTransactionsByDateRange(db, start, end),
      summarizeTransactionsByDateRange(db, prevYearRange.start, prevYearRange.end),
    ]);
    const summary = computeMonthlySummary(yearItems);

    return {
      scope: 'year',
      periodKey: String(params.year),
      dateRangeLabel: null,
      summary,
      dailyAvgExpenseCents: computeYearDailyAvgExpenseCents(
        summary.expenseCents,
        params.year,
        todayIso
      ),
      savingsRatePercent: computeSavingsRatePercent(summary.incomeCents, summary.expenseCents),
      comparison: {
        previous: buildPeriodComparisonSnapshot('同比上年', summary, prevYearSummary),
        yearOverYear: null,
      },
      highlights: buildPeriodHighlights(yearItems),
      expenseByCategory: buildCategoryBreakdown(yearItems, 'expense'),
      incomeByCategory: buildCategoryBreakdown(yearItems, 'income'),
      expenseByAccount: buildAccountBreakdown(yearItems, 'expense'),
      incomeByAccount: buildAccountBreakdown(yearItems, 'income'),
      topExpenses: buildTopTransactions(yearItems, 'expense', 5),
      topIncomes: buildTopTransactions(yearItems, 'income', 5),
      trendTitle: `${params.year}年各月趋势`,
      trendGranularity: 'month',
      trendPoints: buildYearMonthlyTrend(params.year, yearItems),
    };
  }

  // all：全周期汇总（隐藏任何历史遗留的期初余额调账项）
  const allItems = (await findAllTransactionsForExport(db)).filter(
    (item) => !(item.type === 'adjustment' && item.adjustmentKind === 'opening')
  );
  const summary = computeMonthlySummary(allItems);

  let dateRangeLabel: string | null = null;
  if (allItems.length > 0) {
    let earliest = allItems[0]!.occurredOn;
    let latest = allItems[0]!.occurredOn;
    for (const item of allItems) {
      if (item.occurredOn < earliest) earliest = item.occurredOn;
      if (item.occurredOn > latest) latest = item.occurredOn;
    }
    dateRangeLabel = earliest === latest ? earliest : `${earliest} 至 ${latest}`;
  }

  return {
    scope: 'all',
    periodKey: 'all',
    dateRangeLabel,
    summary,
    dailyAvgExpenseCents: computeAllTimeDailyAvgExpenseCents(
      summary.expenseCents,
      allItems,
      todayIso
    ),
    savingsRatePercent: computeSavingsRatePercent(summary.incomeCents, summary.expenseCents),
    comparison: null,
    highlights: buildPeriodHighlights(allItems),
    expenseByCategory: buildCategoryBreakdown(allItems, 'expense'),
    incomeByCategory: buildCategoryBreakdown(allItems, 'income'),
    expenseByAccount: buildAccountBreakdown(allItems, 'expense'),
    incomeByAccount: buildAccountBreakdown(allItems, 'income'),
    topExpenses: buildTopTransactions(allItems, 'expense', 5),
    topIncomes: buildTopTransactions(allItems, 'income', 5),
    trendTitle: '年度收支趋势',
    trendGranularity: 'year',
    trendPoints: buildAllYearsTrend(allItems, todayIso),
  };
}

/**
 * 资产变化趋势报告：以当前账户余额为锚点，用全量流水按月逆推回放，
 * 得到近 6 月 / 近 12 月 / 全部历史的月末净资产 / 总资产 / 总负债序列。
 * 只读编排：accounts 与 transactions 均为只读查询，无任何写入。
 */
export async function getAssetTrendReport(
  db: SqlExecutor,
  range: AssetTrendRange,
  todayIso: string = getTodayIsoDate()
): Promise<AssetTrendReport> {
  const [accounts, transactions] = await Promise.all([
    findAllAccounts(db, true),
    findAllTransactionsForExport(db),
  ]);
  const series = computeAssetTrendSeries({
    accounts,
    transactions,
    currentMonthKey: todayIso.slice(0, 7),
    range,
  });
  return {
    ...series,
    insights: buildAssetTrendInsights({
      points: series.points,
      accounts,
      transactions,
    }),
  };
}

/** 单账户看板完整数据（账户身份 + 只读流水聚合报告） */
export interface AccountDashboardData {
  account: Account;
  report: AccountDashboardReport;
}

/** 看板专用流水行（聚合仅需分类归属字段，账户名等展示字段以空值补齐视图形状） */
interface AccountDashboardRow {
  id: string;
  type: TransactionListItem['type'];
  amount_cents: number;
  category_id: string | null;
  account_id: string;
  to_account_id: string | null;
  refund_of_id: string | null;
  adjustment_kind: AdjustmentKind | null;
  adjustment_delta_cents: number | null;
  balance_before_cents: number | null;
  balance_after_cents: number | null;
  occurred_on: string;
  note: string;
  created_at: string;
  updated_at: string;
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
  category_parent_id: string | null;
  category_parent_name: string | null;
  category_parent_icon: string | null;
  category_parent_color: string | null;
}

/**
 * 单账户统计看板报告：账户身份 + 该账户全部关联流水（两端任一命中）的只读聚合。
 * 单次参数化 SELECT 覆盖累计收支、近 30 天 / 近 12 月趋势与支出分类构成；
 * 口径见 account-dashboard-rules（转账 / 还款 / 调账均按账户视角方向计入流入或流出）。
 */
export async function getAccountDashboardReport(
  db: SqlExecutor,
  accountId: string,
  todayIso: string = getTodayIsoDate()
): Promise<AccountDashboardData | null> {
  const account = await findAccountById(db, accountId);
  if (!account) {
    return null;
  }
  const rows = await db.getAll<AccountDashboardRow>(
    `SELECT
       t.id, t.type, t.amount_cents, t.category_id, t.account_id, t.to_account_id,
       t.refund_of_id, t.adjustment_kind, t.adjustment_delta_cents,
       t.balance_before_cents, t.balance_after_cents,
       t.occurred_on, t.note, t.created_at, t.updated_at,
       c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
       p.id AS category_parent_id, p.name AS category_parent_name,
       p.icon AS category_parent_icon, p.color AS category_parent_color
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN categories p ON p.id = c.parent_id
     WHERE (t.account_id = ? OR t.to_account_id = ?)
       AND NOT (t.type = 'adjustment' AND t.adjustment_kind = 'opening')`,
    [accountId, accountId]
  );
  const items: TransactionListItem[] = rows.map((row) => ({
    id: row.id,
    type: row.type,
    amountCents: row.amount_cents,
    categoryId: row.category_id,
    accountId: row.account_id,
    toAccountId: row.to_account_id,
    refundOfId: row.refund_of_id,
    feeOfId: null,
    cycleStatementDate: null,
    counterparty: '',
    adjustmentKind: row.adjustment_kind,
    adjustmentDeltaCents: row.adjustment_delta_cents,
    balanceBeforeCents: row.balance_before_cents,
    balanceAfterCents: row.balance_after_cents,
    occurredOn: row.occurred_on,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    categoryName: row.category_name,
    categoryIcon: row.category_icon,
    categoryColor: row.category_color,
    categoryParentId: row.category_parent_id,
    categoryParentName: row.category_parent_name,
    categoryParentIcon: row.category_parent_icon,
    categoryParentColor: row.category_parent_color,
    accountName: '',
    toAccountName: null,
    refundedCents: 0,
  }));
  return { account, report: buildAccountDashboardReport(items, accountId, todayIso) };
}
