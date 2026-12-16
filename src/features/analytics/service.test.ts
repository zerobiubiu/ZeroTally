import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { setRefundAccountingMode } from '../settings/repository';
import {
  createRefundTransaction,
  createRepaymentTransaction,
  createTransaction,
} from '../transactions/service';
import {
  getAccountDashboardReport,
  getMonthlyAnalytics,
  getScopedAnalytics,
} from './service';

describe('analytics 账务分析服务集成测试（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);

    const now = new Date().toISOString();
    const extraAccounts = [
      ['acc_wechat', '微信零钱', 'asset', 'digital', 0, 1, 'chatbubble-ellipses-outline', '#059669', 15],
      ['acc_alipay', '支付宝', 'asset', 'digital', 0, 1, 'phone-portrait-outline', '#0284C7', 20],
      ['acc_bank', '银行储蓄卡', 'asset', 'bank', 0, 1, 'card-outline', '#0F766E', 30],
      ['acc_credit', '信用卡', 'liability', 'credit', 0, 1, 'card-outline', '#E11D48', 50],
    ] as const;
    for (const [id, name, kind, category, bal, include, icon, color, sortOrder] of extraAccounts) {
      await db.run(
        `INSERT INTO accounts (
          id, name, kind, category, balance_cents, include_in_net_worth,
          icon, color, note, is_archived, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, ?, ?)`,
        [id, name, kind, category, bal, include, icon, color, sortOrder, now, now]
      );
    }
  });

  afterEach(() => {
    close();
  });

  it('单次查询聚合指定月份收支分布、日均、结余率与近 6 月趋势', async () => {
    await createTransaction(db, {
      type: 'income',
      amountCents: 1_000_000,
      categoryId: 'cat_inc_salary',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-05',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 150_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-10',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 50_000,
      categoryId: 'cat_exp_transport',
      accountId: 'acc_alipay',
      toAccountId: null,
      occurredOn: '2026-11-12',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 80_000,
      categoryId: 'cat_exp_shopping',
      accountId: 'acc_credit',
      toAccountId: null,
      occurredOn: '2026-09-18',
    });

    const report = await getMonthlyAnalytics(db, '2026-11', '2026-11-20');
    expect(report.summary.expenseCents).toBe(200_000);
    expect(report.summary.incomeCents).toBe(1_000_000);
    expect(report.summary.balanceCents).toBe(800_000);
    expect(report.dailyAvgExpenseCents).toBe(10_000);
    expect(report.savingsRatePercent).toBe(80);
    expect(report.expenseByCategory[0]?.categoryId).toBe('cat_exp_food');
    expect(report.expenseByCategory[0]?.percentage).toBe(75);
    expect(report.expenseByAccount).toHaveLength(2);
    expect(report.trend6Months).toHaveLength(6);
    expect(report.trend6Months.find((p) => p.monthKey === '2026-09')?.expenseCents).toBe(80_000);
  });

  it('真实 SQLite 查询时将二级分类流水并入对应一级分类排行', async () => {
    await createTransaction(db, {
      type: 'expense',
      amountCents: 3_000,
      categoryId: 'cat_exp_food_lunch',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-10',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 2_000,
      categoryId: 'cat_exp_food_drinks',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-11',
    });
    await createTransaction(db, {
      type: 'income',
      amountCents: 500_000,
      categoryId: 'cat_inc_salary_base',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-05',
    });

    const report = await getMonthlyAnalytics(db, '2026-11', '2026-11-20');
    expect(report.expenseByCategory).toHaveLength(1);
    expect(report.expenseByCategory[0]).toMatchObject({
      categoryId: 'cat_exp_food',
      name: '餐饮饮食',
      totalCents: 5_000,
      count: 2,
      percentage: 100,
    });
    expect(report.incomeByCategory[0]).toMatchObject({
      categoryId: 'cat_inc_salary',
      name: '职业薪酬',
      totalCents: 500_000,
    });
  });

  it('同月退款默认记收入，冲减后只改原支出统计额，大额详情仍保留原金额', async () => {
    const exp = await createTransaction(db, {
      type: 'expense',
      amountCents: 10_000,
      categoryId: 'cat_exp_shopping_daily',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-10',
    });
    await createRefundTransaction(db, {
      originalTransactionId: exp.id,
      amountCents: 4_000,
      accountId: 'acc_wechat',
      occurredOn: '2026-11-12',
    });

    const initial = await getMonthlyAnalytics(db, '2026-11', '2026-11-20');
    expect(initial.summary).toMatchObject({ expenseCents: 10_000, incomeCents: 4_000 });
    expect(initial.topExpenses[0]?.effectiveCents).toBe(10_000);
    expect(initial.topIncomes[0]).toMatchObject({
      transaction: { type: 'refund', refundOfId: exp.id }, effectiveCents: 4_000,
    });

    await setRefundAccountingMode(db, 'offset');
    const report = await getMonthlyAnalytics(db, '2026-11', '2026-11-20');
    expect(report.summary.expenseCents).toBe(6_000);
    expect(report.summary.incomeCents).toBe(0);
    expect(report.expenseByCategory).toHaveLength(1);
    expect(report.expenseByCategory[0]).toMatchObject({
      categoryId: 'cat_exp_shopping',
      totalCents: 6_000,
      count: 1,
      percentage: 100,
    });
    expect(report.incomeByCategory).toHaveLength(0);
  });


  it('支持按年与全部时间维度生成统计汇总及趋势', async () => {
    await createTransaction(db, {
      type: 'expense',
      amountCents: 12_000,
      categoryId: 'cat_exp_food_lunch',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2025-12-20',
    });
    await createTransaction(db, {
      type: 'income',
      amountCents: 300_000,
      categoryId: 'cat_inc_salary',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-03-05',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 50_000,
      categoryId: 'cat_exp_transport_metro',
      accountId: 'acc_alipay',
      toAccountId: null,
      occurredOn: '2026-11-15',
    });

    const yearReport = await getScopedAnalytics(db, {
      scope: 'year',
      monthKey: '2026-11',
      year: 2026,
      todayIso: '2026-11-26',
    });
    expect(yearReport.summary.incomeCents).toBe(300_000);
    expect(yearReport.summary.expenseCents).toBe(50_000);
    expect(yearReport.trendPoints).toHaveLength(12);
    expect(yearReport.trendPoints[2]?.incomeCents).toBe(300_000);
    expect(yearReport.trendPoints[10]?.expenseCents).toBe(50_000);

    const allReport = await getScopedAnalytics(db, {
      scope: 'all',
      monthKey: '2026-11',
      year: 2026,
      todayIso: '2026-11-26',
    });
    expect(allReport.summary.expenseCents).toBe(62_000);
    expect(allReport.summary.incomeCents).toBe(300_000);
    expect(allReport.dateRangeLabel).toBe('2025-12-20 至 2026-11-15');
    expect(allReport.trendPoints.map((pt) => pt.key)).toEqual(['2025', '2026']);
  });

  it('按月与按年分析输出环比/同比增减、二级分类 children 及大额单笔排行', async () => {
    // 去年同月
    await createTransaction(db, {
      type: 'expense',
      amountCents: 10_000,
      categoryId: 'cat_exp_food_lunch',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2025-11-10',
    });
    // 上月
    await createTransaction(db, {
      type: 'expense',
      amountCents: 20_000,
      categoryId: 'cat_exp_food_lunch',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-10-12',
    });
    // 本月两笔二级分类支出
    await createTransaction(db, {
      type: 'expense',
      amountCents: 18_000,
      categoryId: 'cat_exp_food_lunch',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-08',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 12_000,
      categoryId: 'cat_exp_food_drinks',
      accountId: 'acc_alipay',
      toAccountId: null,
      occurredOn: '2026-11-08',
    });

    const report = await getScopedAnalytics(db, {
      scope: 'month',
      monthKey: '2026-11',
      year: 2026,
      todayIso: '2026-11-20',
    });

    expect(report.comparison?.previous.expenseDelta).toEqual({
      deltaCents: 10_000,
      changePercent: 50,
    });
    expect(report.comparison?.yearOverYear?.expenseDelta).toEqual({
      deltaCents: 20_000,
      changePercent: 200,
    });
    expect(report.expenseByCategory[0]?.children).toHaveLength(2);
    expect(report.expenseByCategory[0]?.children[0]?.categoryId).toBe('cat_exp_food_lunch');
    expect(report.highlights.activeExpenseDays).toBe(1);
    expect(report.highlights.peakExpenseDay).toEqual({
      occurredOn: '2026-11-08',
      totalCents: 30_000,
    });
    expect(report.topExpenses).toHaveLength(2);
    expect(report.topExpenses[0]?.effectiveCents).toBe(18_000);
    // 按月视图默认展示「本月单日分析」全月逐日柱图数据
    expect(report.trendTitle).toBe('本月单日分析');
    expect(report.trendGranularity).toBe('day');
    expect(report.trendPoints).toHaveLength(30);
    const day08 = report.trendPoints.find((pt) => pt.key === '2026-11-08');
    expect(day08).toMatchObject({
      label: '8日',
      expenseCents: 30_000,
      incomeCents: 0,
      balanceCents: -30_000,
      transactionCount: 2,
    });
    expect(report.trendPoints.find((pt) => pt.key === '2026-11-20')).toMatchObject({
      expenseCents: 0,
      incomeCents: 0,
      transactionCount: 0,
    });
  });
});

describe('analytics 单账户看板服务集成测试（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);

    const now = new Date().toISOString();
    const extraAccounts = [
      ['acc_wechat', '微信零钱', 'asset', 'digital', 0, 1, 'chatbubble-ellipses-outline', '#059669', 15],
      ['acc_bank', '银行储蓄卡', 'asset', 'bank', 0, 1, 'card-outline', '#0F766E', 30],
      ['acc_credit', '信用卡', 'liability', 'credit', 0, 1, 'card-outline', '#E11D48', 50],
    ] as const;
    for (const [id, name, kind, category, bal, include, icon, color, sortOrder] of extraAccounts) {
      await db.run(
        `INSERT INTO accounts (
          id, name, kind, category, balance_cents, include_in_net_worth,
          icon, color, note, is_archived, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, ?, ?)`,
        [id, name, kind, category, bal, include, icon, color, sortOrder, now, now]
      );
    }
  });

  afterEach(() => {
    close();
  });

  it('单次聚合账户视角流入流出：转账双向、退款抵扣、还款含手续费、双窗口与分类构成', async () => {
    // 微信视角：收入 1000、支出 150、退款 50（抵扣）、转出 200 到银行、收到银行转入 80、转出还款 300 + 手续费 12
    await createTransaction(db, {
      type: 'income',
      amountCents: 100_000,
      categoryId: 'cat_inc_salary',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-05',
    });
    const expense = await createTransaction(db, {
      type: 'expense',
      amountCents: 15_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-10',
    });
    await createRefundTransaction(db, {
      originalTransactionId: expense.id,
      amountCents: 5_000,
      accountId: 'acc_wechat',
      occurredOn: '2026-11-12',
    });
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 20_000,
      categoryId: null,
      accountId: 'acc_wechat',
      toAccountId: 'acc_bank',
      occurredOn: '2026-11-15',
    });
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 8_000,
      categoryId: null,
      accountId: 'acc_bank',
      toAccountId: 'acc_wechat',
      occurredOn: '2026-11-16',
    });
    // 先给信用卡制造欠款，再还款（还款额不得超过当前欠款）
    await createTransaction(db, {
      type: 'expense',
      amountCents: 50_000,
      categoryId: 'cat_exp_shopping',
      accountId: 'acc_credit',
      toAccountId: null,
      occurredOn: '2026-10-01',
    });
    await createRepaymentTransaction(db, {
      liabilityAccountId: 'acc_credit',
      sourceAccountId: 'acc_wechat',
      amountCents: 30_000,
      feeCents: 1_200,
      occurredOn: '2026-11-20',
    });

    const data = await getAccountDashboardReport(db, 'acc_wechat', '2026-11-30');
    expect(data).not.toBeNull();
    expect(data!.account.name).toBe('微信零钱');
    // 流入 = 100000 + 8000 + 5000（退款入账）；流出 = 15000 + 20000 + 30000 + 1200（手续费为普通支出）
    expect(data!.report.totals).toEqual({
      inflowCents: 113_000,
      outflowCents: 66_200,
      netCents: 46_800,
      count: 7,
    });
    expect(data!.report.dailyPoints).toHaveLength(30);
    expect(data!.report.monthlyPoints).toHaveLength(12);
    // 11 月：流入 113000；流出 66200（10 月信用卡支出不属于本账户）
    const nov = data!.report.monthlyPoints[11]!;
    expect(nov.key).toBe('2026-11');
    expect(nov.inflowCents).toBe(113_000);
    expect(nov.outflowCents).toBe(66_200);
    // 默认计入收入：实际资金流入/流出不变，支出分类保留原额 15000
    const shares = data!.report.expenseCategories;
    expect(shares).toHaveLength(2);
    expect(shares[0]!.name).toBe('餐饮饮食');
    expect(shares[0]!.totalCents).toBe(15_000);
    expect(shares[0]!.percentage).toBe(92.6);
    expect(shares[1]!.totalCents).toBe(1_200);
    expect(shares[1]!.percentage).toBe(7.4);

    // 切到冲减：看板真实资金流不变，支出分类改为原额减退款 10000
    await setRefundAccountingMode(db, 'offset');
    const offsetData = await getAccountDashboardReport(db, 'acc_wechat', '2026-11-30');
    expect(offsetData!.report.totals).toEqual(data!.report.totals);
    expect(offsetData!.report.expenseCategories).toMatchObject([
      { name: '餐饮饮食', totalCents: 10_000, percentage: 89.3 },
      { totalCents: 1_200, percentage: 10.7 },
    ]);
  });

  it('负债账户视角：消费计流出、收到还款计流入；不存在的账户返回 null', async () => {
    await createTransaction(db, {
      type: 'expense',
      amountCents: 50_000,
      categoryId: 'cat_exp_shopping',
      accountId: 'acc_credit',
      toAccountId: null,
      occurredOn: '2026-11-02',
    });
    await createRepaymentTransaction(db, {
      liabilityAccountId: 'acc_credit',
      sourceAccountId: 'acc_bank',
      amountCents: 20_000,
      occurredOn: '2026-11-20',
    });

    const data = await getAccountDashboardReport(db, 'acc_credit', '2026-11-30');
    expect(data!.report.totals).toEqual({
      inflowCents: 20_000,
      outflowCents: 50_000,
      netCents: -30_000,
      count: 2,
    });
    expect(data!.account.balanceCents).toBe(-30_000);

    expect(await getAccountDashboardReport(db, 'acc_missing', '2026-11-30')).toBeNull();
  });
});
