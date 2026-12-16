import { describe, expect, it } from 'vitest';
import type { TransactionListItem } from '../transactions/types';
import {
  ACCOUNT_DASHBOARD_DAILY_DAYS,
  ACCOUNT_DASHBOARD_MONTHLY_MONTHS,
  ACCOUNT_DASHBOARD_TOP_CATEGORY_LIMIT,
  buildAccountDailyFlowTrend,
  buildAccountDashboardReport,
  buildAccountExpenseCategoryShares,
  buildAccountMonthlyFlowTrend,
  computeAccountFlowContribution,
  computeAccountFlowTotals,
} from './account-dashboard-rules';

const ACC = 'acc_a';
const OTHER = 'acc_b';

function makeItem(overrides: Partial<TransactionListItem>): TransactionListItem {
  return {
    id: 'tx_1',
    type: 'expense',
    amountCents: 1000,
    categoryId: 'cat_exp_food',
    accountId: ACC,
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
    accountName: '钱包',
    toAccountName: null,
    refundedCents: 0,
    ...overrides,
  };
}

describe('account-dashboard 单账户视角流入 / 流出口径', () => {
  it('支出计流出、收入与退款入账均计流入（流入/流出恒非负，净流水恒等）', () => {
    expect(
      computeAccountFlowContribution(makeItem({ type: 'expense', amountCents: 3000 }), ACC)
    ).toEqual({ inflowCents: 0, outflowCents: 3000 });
    expect(
      computeAccountFlowContribution(makeItem({ type: 'income', amountCents: 5000 }), ACC)
    ).toEqual({ inflowCents: 5000, outflowCents: 0 });
    expect(
      computeAccountFlowContribution(makeItem({ type: 'refund', amountCents: 800 }), ACC)
    ).toEqual({ inflowCents: 800, outflowCents: 0 });
  });

  it('转账按转出 / 转入方向计入本账户流出 / 流入，两端均非本账户返回 null', () => {
    const outgoing = makeItem({
      type: 'transfer',
      amountCents: 20000,
      accountId: ACC,
      toAccountId: OTHER,
    });
    expect(computeAccountFlowContribution(outgoing, ACC)).toEqual({
      inflowCents: 0,
      outflowCents: 20000,
    });
    expect(computeAccountFlowContribution(outgoing, OTHER)).toEqual({
      inflowCents: 20000,
      outflowCents: 0,
    });
    expect(
      computeAccountFlowContribution(
        makeItem({ type: 'transfer', accountId: 'acc_x', toAccountId: 'acc_y' }),
        ACC
      )
    ).toBeNull();
  });

  it('还款：负债账户收到还款计流入，付款资产账户计流出，无关账户 null', () => {
    const repayment = makeItem({
      type: 'repayment',
      amountCents: 15000,
      accountId: 'acc_credit',
      toAccountId: ACC,
      categoryId: null,
      categoryName: null,
    });
    expect(computeAccountFlowContribution(repayment, 'acc_credit')).toEqual({
      inflowCents: 15000,
      outflowCents: 0,
    });
    expect(computeAccountFlowContribution(repayment, ACC)).toEqual({
      inflowCents: 0,
      outflowCents: 15000,
    });
    expect(computeAccountFlowContribution(repayment, OTHER)).toBeNull();
  });

  it('非本账户的支出 / 收入 / 退款一律不计入', () => {
    expect(computeAccountFlowContribution(makeItem({ accountId: OTHER }), ACC)).toBeNull();
    expect(
      computeAccountFlowContribution(makeItem({ type: 'income', accountId: OTHER }), ACC)
    ).toBeNull();
    expect(
      computeAccountFlowContribution(makeItem({ type: 'refund', accountId: OTHER }), ACC)
    ).toBeNull();
  });

  it('累计汇总：净流水 = 流入 − 流出，退款计入流入且流出非负，笔数含全部关联流水', () => {
    const items = [
      makeItem({ id: '1', type: 'income', amountCents: 100000 }),
      makeItem({ id: '2', type: 'expense', amountCents: 30000 }),
      makeItem({ id: '3', type: 'refund', amountCents: 5000 }),
      makeItem({ id: '4', type: 'transfer', amountCents: 20000, toAccountId: OTHER }),
      makeItem({ id: '5', type: 'transfer', amountCents: 8000, accountId: OTHER, toAccountId: ACC }),
    ];
    expect(computeAccountFlowTotals(items, ACC)).toEqual({
      inflowCents: 113000,
      outflowCents: 50000,
      netCents: 63000,
      count: 5,
    });
  });
});

describe('account-dashboard 趋势窗口', () => {
  it('近 30 天逐日窗口升序含今日，无流水日补零，窗口外不计入', () => {
    const items = [
      makeItem({ id: '1', occurredOn: '2026-11-30', amountCents: 1200 }),
      makeItem({ id: '2', type: 'income', occurredOn: '2026-11-01', amountCents: 9900 }),
      // 窗口起点前一天（10-31）不计入
      makeItem({ id: '3', occurredOn: '2026-10-31', amountCents: 77700 }),
    ];
    const points = buildAccountDailyFlowTrend(items, ACC, '2026-11-30', ACCOUNT_DASHBOARD_DAILY_DAYS);
    expect(points).toHaveLength(30);
    expect(points[0]!.key).toBe('2026-11-01');
    expect(points[0]!.label).toBe('1日');
    expect(points[0]!.inflowCents).toBe(9900);
    expect(points[29]!.key).toBe('2026-11-30');
    expect(points[29]!.outflowCents).toBe(1200);
    expect(points[15]!.inflowCents).toBe(0);
    expect(points[15]!.outflowCents).toBe(0);
    expect(points.reduce((sum, p) => sum + p.outflowCents, 0)).toBe(1200);
  });

  it('日窗口跨年边界正确（2026-01-05 结尾回溯到 2025-12-07）', () => {
    const points = buildAccountDailyFlowTrend([], ACC, '2026-01-05', 30);
    expect(points[0]!.key).toBe('2025-12-07');
    expect(points[29]!.key).toBe('2026-01-05');
  });

  it('近 12 月逐月窗口升序含本月，退款计入当月流入，转账按视角方向', () => {
    const items = [
      makeItem({ id: '1', occurredOn: '2026-11-10', amountCents: 4000 }),
      makeItem({ id: '2', type: 'refund', occurredOn: '2026-11-12', amountCents: 1000 }),
      makeItem({ id: '3', type: 'transfer', occurredOn: '2025-12-25', amountCents: 6000, accountId: OTHER, toAccountId: ACC }),
      // 窗口起点前一月不计入
      makeItem({ id: '4', occurredOn: '2025-11-30', amountCents: 50000 }),
    ];
    const points = buildAccountMonthlyFlowTrend(items, ACC, '2026-11', ACCOUNT_DASHBOARD_MONTHLY_MONTHS);
    expect(points).toHaveLength(12);
    expect(points[0]!.key).toBe('2025-12');
    expect(points[0]!.label).toBe('12月');
    expect(points[0]!.inflowCents).toBe(6000);
    expect(points[11]!.key).toBe('2026-11');
    expect(points[11]!.inflowCents).toBe(1000);
    expect(points[11]!.outflowCents).toBe(4000);
    expect(points[5]!.outflowCents).toBe(0);
  });
});

describe('account-dashboard 支出分类构成', () => {
  it('仅统计本账户支出，二级并入一级，按退款处理设置决定是否冲减原单', () => {
    const items = [
      makeItem({ id: '1', amountCents: 5000, refundedCents: 2000 }),
      makeItem({
        id: '2',
        amountCents: 3000,
        categoryId: 'cat_exp_food_lunch',
        categoryName: '午餐',
        categoryParentId: 'cat_exp_food',
        categoryParentName: '餐饮美食',
        categoryParentIcon: 'restaurant-outline',
        categoryParentColor: '#D97706',
      }),
      makeItem({ id: '3', type: 'refund', amountCents: 2000, refundOfId: '1' }),
      makeItem({
        id: '4',
        amountCents: 6000,
        categoryId: 'cat_exp_transport',
        categoryName: '交通出行',
        categoryIcon: 'bus-outline',
      }),
      // 他账户支出不计入
      makeItem({ id: '5', accountId: OTHER, amountCents: 99900 }),
      // 收入 / 转账不计入分类构成
      makeItem({ id: '6', type: 'income', amountCents: 100000 }),
    ];
    expect(buildAccountExpenseCategoryShares(items, ACC, ACCOUNT_DASHBOARD_TOP_CATEGORY_LIMIT))
      .toMatchObject([
        { name: '餐饮美食', totalCents: 8000, count: 2, percentage: 57.1 },
        { name: '交通出行', totalCents: 6000, count: 1, percentage: 42.9 },
      ]);
    const shares = buildAccountExpenseCategoryShares(
      items.map((item) => ({ ...item, offsetRefunds: true })),
      ACC,
      ACCOUNT_DASHBOARD_TOP_CATEGORY_LIMIT
    );
    expect(shares).toHaveLength(2);
    // 两类净额相等（各 6000）时保持首见顺序（稳定排序，与权威分类口径一致）
    expect(shares[0]!.name).toBe('餐饮美食');
    expect(shares[0]!.totalCents).toBe(6000);
    expect(shares[0]!.count).toBe(2);
    expect(shares[0]!.percentage).toBe(50);
    expect(shares[1]!.name).toBe('交通出行');
    expect(shares[1]!.totalCents).toBe(6000);
    expect(shares[1]!.percentage).toBe(50);
  });

  it('limit 截断只保留前 N 项且占比仍以全部正净额合计为基数', () => {
    const items = [1, 2, 3].map((n) =>
      makeItem({
        id: `tx_${n}`,
        amountCents: n * 1000,
        categoryId: `cat_${n}`,
        categoryName: `分类${n}`,
      })
    );
    const shares = buildAccountExpenseCategoryShares(items, ACC, 2);
    expect(shares).toHaveLength(2);
    expect(shares[0]!.name).toBe('分类3');
    expect(shares[0]!.percentage).toBe(50);
    expect(shares[1]!.percentage).toBe(33.3);
  });
});

describe('account-dashboard 报告组装', () => {
  it('空流水账户得到全零汇总与完整补零窗口', () => {
    const report = buildAccountDashboardReport([], ACC, '2026-11-30');
    expect(report.totals).toEqual({ inflowCents: 0, outflowCents: 0, netCents: 0, count: 0 });
    expect(report.dailyPoints).toHaveLength(30);
    expect(report.monthlyPoints).toHaveLength(12);
    expect(report.expenseCategories).toEqual([]);
  });

  it('汇总 / 双窗口 / 分类构成同源一致（确定性）', () => {
    const items = [
      makeItem({ id: '1', type: 'income', occurredOn: '2026-11-05', amountCents: 200000 }),
      makeItem({ id: '2', occurredOn: '2026-11-20', amountCents: 30000 }),
      makeItem({ id: '3', occurredOn: '2026-06-15', amountCents: 10000 }),
    ];
    const report = buildAccountDashboardReport(items, ACC, '2026-11-30');
    expect(report.totals).toEqual({
      inflowCents: 200000,
      outflowCents: 40000,
      netCents: 160000,
      count: 3,
    });
    // 6 月支出在月窗口内、不在日窗口内
    expect(report.monthlyPoints.reduce((sum, p) => sum + p.outflowCents, 0)).toBe(40000);
    expect(report.dailyPoints.reduce((sum, p) => sum + p.outflowCents, 0)).toBe(30000);
    expect(report.expenseCategories[0]!.totalCents).toBe(40000);
    expect(report.expenseCategories[0]!.percentage).toBe(100);
    // 重复调用结果完全一致（纯函数确定性）
    expect(buildAccountDashboardReport(items, ACC, '2026-11-30')).toEqual(report);
  });

  it('调账按正负方向计入流入或流出，且不进入支出分类占比', () => {
    const items = [
      makeItem({
        id: 'adj_up',
        type: 'adjustment',
        categoryId: null,
        amountCents: 12000,
        adjustmentKind: 'opening',
        adjustmentDeltaCents: 12000,
        occurredOn: '2026-11-01',
      }),
      makeItem({
        id: 'adj_down',
        type: 'adjustment',
        categoryId: null,
        amountCents: 3000,
        adjustmentKind: 'settle',
        adjustmentDeltaCents: -3000,
        occurredOn: '2026-11-15',
      }),
    ];
    const report = buildAccountDashboardReport(items, ACC, '2026-11-30');
    expect(report.totals).toEqual({
      inflowCents: 12000,
      outflowCents: 3000,
      netCents: 9000,
      count: 2,
    });
    expect(report.expenseCategories).toEqual([]);
  });
});