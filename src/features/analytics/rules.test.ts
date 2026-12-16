import { describe, expect, it } from 'vitest';
import type { TransactionListItem } from '../transactions/types';
import {
  buildAccountBreakdown,
  buildCategoryBreakdown,
  buildMonthDailyTrend,
  buildPeriodHighlights,
  buildSixMonthTrend,
  buildTopTransactions,
  computeDailyAvgExpenseCents,
  computeMetricDelta,
  computeSavingsRatePercent,
  pickDefaultSelectedDayKey,
} from './rules';

function makeItem(overrides: Partial<TransactionListItem>): TransactionListItem {
  return {
    id: 'tx_1',
    type: 'expense',
    amountCents: 1000,
    categoryId: 'cat_exp_food',
    accountId: 'acc_wechat',
    toAccountId: null,
    refundOfId: null,
    feeOfId: null,
    cycleStatementDate: null,
    counterparty: '',
    adjustmentKind: null,
    adjustmentDeltaCents: null,
    balanceBeforeCents: null,
    balanceAfterCents: null,
    occurredOn: '2026-11-20',
    note: '',
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
    categoryName: '餐饮美食',
    categoryIcon: 'restaurant-outline',
    categoryColor: '#D97706',
    categoryParentId: null,
    categoryParentName: null,
    categoryParentIcon: null,
    categoryParentColor: null,
    accountName: '微信零钱',
    toAccountName: null,
    refundedCents: 0,
    ...overrides,
  };
}

describe('analytics 账务分析纯规则', () => {
  it('按金额降序聚合分类与账户占比，且忽略转账记录', () => {
    const items: TransactionListItem[] = [
      makeItem({ id: '1', categoryId: 'c1', categoryName: '餐饮', accountId: 'a1', accountName: '微信', amountCents: 3000 }),
      makeItem({ id: '2', categoryId: 'c2', categoryName: '交通', accountId: 'a2', accountName: '支付宝', amountCents: 7000 }),
      makeItem({ id: '3', type: 'transfer', categoryId: null, categoryName: null, accountId: 'a1', toAccountId: 'a2', amountCents: 50000 }),
    ];

    const cats = buildCategoryBreakdown(items, 'expense');
    expect(cats).toHaveLength(2);
    expect(cats[0]?.name).toBe('交通');
    expect(cats[0]?.percentage).toBe(70);
    expect(cats[1]?.name).toBe('餐饮');
    expect(cats[1]?.percentage).toBe(30);

    const accs = buildAccountBreakdown(items, 'expense');
    expect(accs[0]?.name).toBe('支付宝');
    expect(accs[0]?.percentage).toBe(70);
  });

  it('将二级分类金额与笔数并入所属一级分类汇总', () => {
    const items: TransactionListItem[] = [
      makeItem({
        id: '1',
        categoryId: 'cat_exp_food_lunch',
        categoryName: '午餐',
        categoryIcon: 'fast-food-outline',
        categoryParentId: 'cat_exp_food',
        categoryParentName: '餐饮美食',
        categoryParentIcon: 'restaurant-outline',
        categoryParentColor: '#D97706',
        amountCents: 3500,
      }),
      makeItem({
        id: '2',
        categoryId: 'cat_exp_food',
        categoryName: '餐饮美食',
        amountCents: 2500,
      }),
      makeItem({
        id: '3',
        categoryId: 'cat_exp_transport_metro',
        categoryName: '公交地铁',
        categoryIcon: 'subway-outline',
        categoryParentId: 'cat_exp_transport',
        categoryParentName: '交通出行',
        categoryParentIcon: 'bus-outline',
        categoryParentColor: '#0284C7',
        amountCents: 4000,
      }),
    ];

    const cats = buildCategoryBreakdown(items, 'expense');
    expect(cats).toHaveLength(2);
    expect(cats[0]).toMatchObject({
      categoryId: 'cat_exp_food',
      name: '餐饮美食',
      icon: 'restaurant-outline',
      totalCents: 6000,
      count: 2,
      percentage: 60,
    });
    expect(cats[1]).toMatchObject({
      categoryId: 'cat_exp_transport',
      name: '交通出行',
      totalCents: 4000,
      count: 1,
      percentage: 40,
    });
  });

  it('正确计算当月已过天数与历史整月日均支出及结余率', () => {
    expect(computeDailyAvgExpenseCents(10000, '2026-11', '2026-11-10')).toBe(1000);
    expect(computeDailyAvgExpenseCents(31000, '2026-10', '2026-11-10')).toBe(1000);
    expect(computeDailyAvgExpenseCents(29000, '2024-02', '2026-11-10')).toBe(1000);
    expect(computeSavingsRatePercent(100000, 40000)).toBe(60);
    expect(computeSavingsRatePercent(0, 40000)).toBeNull();
  });

  it('生成跨年的连续 6 个月趋势且转账不计入收支', () => {
    const trend = buildSixMonthTrend('2026-02', [
      makeItem({ id: '1', type: 'expense', amountCents: 5000, occurredOn: '2025-12-15' }),
      makeItem({ id: '2', type: 'income', amountCents: 20000, occurredOn: '2026-02-05' }),
      makeItem({ id: '3', type: 'transfer', amountCents: 99900, occurredOn: '2026-02-06' }),
    ]);

    expect(trend.map((t) => t.monthKey)).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(trend[3]?.expenseCents).toBe(5000);
    expect(trend[5]?.incomeCents).toBe(20000);
    expect(trend[5]?.expenseCents).toBe(0);
  });

  it('为存在二级子分类的一级分类生成降序 children 拆分，并保留直接记在一级上的未细分项', () => {
    const items: TransactionListItem[] = [
      makeItem({
        id: '1',
        categoryId: 'cat_exp_food_lunch',
        categoryName: '午餐',
        categoryParentId: 'cat_exp_food',
        categoryParentName: '餐饮美食',
        amountCents: 6000,
      }),
      makeItem({
        id: '2',
        categoryId: 'cat_exp_food_drinks',
        categoryName: '饮品',
        categoryParentId: 'cat_exp_food',
        categoryParentName: '餐饮美食',
        amountCents: 1500,
      }),
      makeItem({
        id: '3',
        categoryId: 'cat_exp_food',
        categoryName: '餐饮美食',
        amountCents: 2500,
      }),
    ];

    const cats = buildCategoryBreakdown(items, 'expense');
    expect(cats).toHaveLength(1);
    expect(cats[0]?.children).toHaveLength(3);
    expect(cats[0]?.children[0]).toMatchObject({
      categoryId: 'cat_exp_food_lunch',
      name: '午餐',
      totalCents: 6000,
      percentage: 60,
    });
    expect(cats[0]?.children[1]).toMatchObject({
      categoryId: 'cat_exp_food',
      name: '未细分',
      totalCents: 2500,
      percentage: 25,
      isDirectParent: true,
    });
    expect(cats[0]?.children[2]).toMatchObject({
      categoryId: 'cat_exp_food_drinks',
      name: '饮品',
      totalCents: 1500,
      percentage: 15,
    });
  });

  it('正确计算环比/同比增减百分比、消费节奏洞察与大额单笔排行', () => {
    expect(computeMetricDelta(12000, 10000)).toEqual({ deltaCents: 2000, changePercent: 20 });
    expect(computeMetricDelta(8000, 0)).toEqual({ deltaCents: 8000, changePercent: null });

    const items: TransactionListItem[] = [
      makeItem({ id: '1', amountCents: 5000, occurredOn: '2026-11-01', refundedCents: 2000 }),
      makeItem({ id: '2', amountCents: 8000, occurredOn: '2026-11-01' }),
      makeItem({ id: '3', type: 'refund', amountCents: 2000, occurredOn: '2026-11-01', refundOfId: '1' }),
      makeItem({ id: '4', amountCents: 4000, occurredOn: '2026-11-05' }),
    ];

    const highlights = buildPeriodHighlights(items);
    expect(highlights.activeExpenseDays).toBe(2);
    expect(highlights.peakExpenseDay).toEqual({ occurredOn: '2026-11-01', totalCents: 13000 });
    expect(highlights.avgExpensePerTxCents).toBe(5667);
    expect(buildTopTransactions(items, 'expense', 2)[1]?.effectiveCents).toBe(5000);
    expect(buildTopTransactions(items, 'income')[0]?.transaction).toBe(items[2]);

    const offsetItems = items.map((item) => ({ ...item, offsetRefunds: true }));
    expect(buildPeriodHighlights(offsetItems)).toEqual({
      activeExpenseDays: 2,
      peakExpenseDay: { occurredOn: '2026-11-01', totalCents: 11000 },
      avgExpensePerTxCents: 5000,
    });
    expect(buildTopTransactions(offsetItems, 'income')).toEqual([]);
    const top = buildTopTransactions(offsetItems, 'expense', 2);
    expect(top).toHaveLength(2);
    expect(top[0]?.transaction.id).toBe('2');
    expect(top[0]?.effectiveCents).toBe(8000);
    expect(top[1]?.transaction.id).toBe('4');
    expect(top[1]?.effectiveCents).toBe(4000);
  });

  it('冲减后保留负额与零额分类、子分类和账户，占比仅按同层正项计算', () => {
    const items = [
      makeItem({
        amountCents: 1000, refundedCents: 1400, offsetRefunds: true,
        categoryParentId: 'food', categoryParentName: '餐饮', categoryId: 'lunch',
      }),
      makeItem({
        id: '2', accountId: 'a2', amountCents: 400, categoryId: 'food', categoryName: '餐饮',
      }),
      makeItem({
        id: '3', accountId: 'a3', categoryId: 'c3',
        amountCents: 500, refundedCents: 500, offsetRefunds: true,
      }),
      makeItem({ id: '4', accountId: 'a2', categoryId: 'c4', amountCents: 300 }),
    ];
    const categories = buildCategoryBreakdown(items, 'expense');
    expect(categories[0]).toMatchObject({ categoryId: 'c4', totalCents: 300, percentage: 100 });
    expect(categories[1]).toMatchObject({
      categoryId: 'food', totalCents: 0, count: 2, percentage: 0,
      children: [{ totalCents: 400, percentage: 100 }, { totalCents: -400, percentage: 0 }],
    });
    expect(categories[2]).toMatchObject({ categoryId: 'c3', totalCents: 0 });
    expect(buildAccountBreakdown(items, 'expense')).toMatchObject([
      { accountId: 'a2', totalCents: 700, percentage: 100 },
      { accountId: 'a3', totalCents: 0, percentage: 0 },
      { accountId: 'acc_wechat', totalCents: -400, percentage: 0 },
    ]);
  });

  it('生成完整逐日序列（含闰年 29 天、退款计收入、忽略转账/调账）并智能选择默认高亮日', () => {
    const febLeap = buildMonthDailyTrend('2024-02', []);
    expect(febLeap).toHaveLength(29);
    expect(febLeap[0]?.key).toBe('2024-02-01');
    expect(febLeap[28]?.key).toBe('2024-02-29');

    const items: TransactionListItem[] = [
      makeItem({ id: '1', type: 'expense', amountCents: 5000, occurredOn: '2026-11-03' }),
      makeItem({ id: '2', type: 'refund', amountCents: 1200, occurredOn: '2026-11-03', refundOfId: '1' }),
      makeItem({ id: '3', type: 'expense', amountCents: 12000, occurredOn: '2026-11-15' }),
      makeItem({ id: '4', type: 'income', amountCents: 80000, occurredOn: '2026-11-10' }),
      makeItem({ id: '5', type: 'transfer', amountCents: 30000, occurredOn: '2026-11-12' }),
      makeItem({
        id: '6',
        type: 'adjustment',
        amountCents: 5000,
        adjustmentKind: 'settle',
        adjustmentDeltaCents: 5000,
        occurredOn: '2026-11-12',
      }),
    ];

    const daily = buildMonthDailyTrend('2026-11', items);
    expect(daily).toHaveLength(30);
    expect(daily[2]).toMatchObject({
      key: '2026-11-03',
      label: '3日',
      expenseCents: 5000,
      incomeCents: 1200,
      balanceCents: -3800,
      transactionCount: 2,
    });
    expect(daily[9]).toMatchObject({
      key: '2026-11-10',
      incomeCents: 80000,
      balanceCents: 80000,
      transactionCount: 1,
    });
    expect(daily[11]).toMatchObject({
      key: '2026-11-12',
      expenseCents: 0,
      incomeCents: 0,
      transactionCount: 0,
    });

    // 今日有支出时优先选今日；否则选峰值日
    expect(pickDefaultSelectedDayKey(daily, 'expense', '2026-11-03')).toBe('2026-11-03');
    expect(pickDefaultSelectedDayKey(daily, 'expense', '2026-11-20')).toBe('2026-11-15');
    expect(pickDefaultSelectedDayKey(daily, 'income', '2026-11-20')).toBe('2026-11-10');
  });
});
