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
import type { TransactionListItem } from '../transactions/types';
import {
  buildAccountBreakdown,
  buildAllYearsTrend,
  buildCategoryBreakdown,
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
  computeAssetTrendSeries,
  type AssetTrendRange,
  type AssetTrendSeries,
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
    const monthly = await getMonthlyAnalytics(db, params.monthKey, todayIso);
    const prevMonthKey = shiftMonthKey(params.monthKey, -1);
    const yoyMonthKey = shiftMonthKey(params.monthKey, -12);
    const prevPoint = monthly.trend6Months.find((pt) => pt.monthKey === prevMonthKey);
    const prevSummary = prevPoint
      ? {
          expenseCents: prevPoint.expenseCents,
          incomeCents: prevPoint.incomeCents,
          balanceCents: prevPoint.balanceCents,
        }
      : { expenseCents: 0, incomeCents: 0, balanceCents: 0 };

    const yoyRange = getMonthDateRange(yoyMonthKey);
    const yoySummary = await summarizeTransactionsByDateRange(db, yoyRange.start, yoyRange.end);

    return {
      scope: 'month',
      periodKey: monthly.monthKey,
      dateRangeLabel: null,
      summary: monthly.summary,
      dailyAvgExpenseCents: monthly.dailyAvgExpenseCents,
      savingsRatePercent: monthly.savingsRatePercent,
      comparison: {
        previous: buildPeriodComparisonSnapshot('环比上月', monthly.summary, prevSummary),
        yearOverYear: buildPeriodComparisonSnapshot('同比去年', monthly.summary, yoySummary),
      },
      highlights: monthly.highlights,
      expenseByCategory: monthly.expenseByCategory,
      incomeByCategory: monthly.incomeByCategory,
      expenseByAccount: monthly.expenseByAccount,
      incomeByAccount: monthly.incomeByAccount,
      topExpenses: monthly.topExpenses,
      topIncomes: monthly.topIncomes,
      trendTitle: '近 6 个月趋势',
      trendGranularity: 'month',
      trendPoints: monthly.trend6Months.map((pt) => ({
        key: pt.monthKey,
        label: pt.label,
        expenseCents: pt.expenseCents,
        incomeCents: pt.incomeCents,
        balanceCents: pt.balanceCents,
      })),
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

  // all：全周期汇总
  const allItems = await findAllTransactionsForExport(db);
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
): Promise<AssetTrendSeries> {
  const [accounts, transactions] = await Promise.all([
    findAllAccounts(db, true),
    findAllTransactionsForExport(db),
  ]);
  return computeAssetTrendSeries({
    accounts,
    transactions,
    currentMonthKey: todayIso.slice(0, 7),
    range,
  });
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
 * 口径见 account-dashboard-rules（转账 / 还款按账户视角方向计入，平账无流水不参与）。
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
       t.refund_of_id, t.occurred_on, t.note, t.created_at, t.updated_at,
       c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
       p.id AS category_parent_id, p.name AS category_parent_name,
       p.icon AS category_parent_icon, p.color AS category_parent_color
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN categories p ON p.id = c.parent_id
     WHERE t.account_id = ? OR t.to_account_id = ?`,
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
