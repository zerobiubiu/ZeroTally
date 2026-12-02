import { describe, expect, it } from 'vitest';
import type { Account } from '../accounts/types';
import {
  buildMonthKeyRange,
  computeAssetTrendSeries,
  type AssetTrendTransaction,
} from './asset-trend-rules';

function makeAccount(overrides: Partial<Account>): Account {
  return {
    id: 'acc_a',
    name: '钱包',
    kind: 'asset',
    templateType: 'funds',
    category: 'cash',
    balanceCents: 0,
    includeInNetWorth: true,
    includeInTotalAssets: true,
    isSelectable: true,
    icon: 'wallet-outline',
    color: '#017853',
    note: '',
    cardNumber: '',
    bankName: '',
    bankBranch: '',
    openedOn: '',
    statementDay: null,
    statementDayRule: 'next',
    repaymentDay: null,
    creditLimitCents: null,
    counterparty: null,
    interestRateBp: null,
    interestStartDate: null,
    depositTermMonths: null,
    depositStartDate: null,
    reminderDaysBefore: null,
    isArchived: false,
    sortOrder: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
    ...overrides,
  };
}

function tx(overrides: Partial<AssetTrendTransaction>): AssetTrendTransaction {
  return {
    type: 'expense',
    amountCents: 1000,
    accountId: 'acc_a',
    toAccountId: null,
    occurredOn: '2026-11-15',
    ...overrides,
  };
}

describe('analytics 资产变化趋势锚点逆推规则', () => {
  it('从当前余额逐笔回滚增量，得到各月末净资产 / 总资产 / 总负债序列', () => {
    // 钱包当前 700 元：11 月收入 1000、11 月支出 300 → 10 月末应为 0
    // 信用卡当前欠 200 元：11 月支出 200 → 10 月末应为 0
    const accounts = [
      makeAccount({ id: 'acc_a', balanceCents: 70000 }),
      makeAccount({
        id: 'acc_c',
        name: '信用卡',
        kind: 'liability',
        templateType: 'credit',
        category: 'credit',
        balanceCents: -20000,
      }),
    ];
    const transactions = [
      tx({ type: 'income', amountCents: 100000, occurredOn: '2026-11-05' }),
      tx({ amountCents: 30000, occurredOn: '2026-11-20' }),
      tx({ accountId: 'acc_c', amountCents: 20000, occurredOn: '2026-11-10' }),
    ];

    const series = computeAssetTrendSeries({
      accounts,
      transactions,
      currentMonthKey: '2026-11',
      range: '6m',
    });

    expect(series.points).toHaveLength(6);
    expect(series.points.map((p) => p.monthKey)).toEqual([
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
    // 当前月 = 锚点实时值
    const nov = series.points[5]!;
    expect(nov.isCurrent).toBe(true);
    expect(nov.netWorthCents).toBe(50000);
    expect(nov.totalAssetsCents).toBe(70000);
    expect(nov.totalLiabilitiesCents).toBe(20000);
    expect(series.current).toEqual({
      netWorthCents: 50000,
      totalAssetsCents: 70000,
      totalLiabilitiesCents: 20000,
    });
    // 10 月末与更早：全部流水已回滚 → 全 0
    for (const point of series.points.slice(0, 5)) {
      expect(point.netWorthCents).toBe(0);
      expect(point.totalAssetsCents).toBe(0);
      expect(point.totalLiabilitiesCents).toBe(0);
    }
    expect(series.earliestMonthKey).toBe('2026-11');
  });

  it('跨月流水正确分界：月末快照只含该月及以前的影响', () => {
    // 当前 500 元 = 9 月末 200 + 10 月收入 400 - 11 月支出 100
    const accounts = [makeAccount({ balanceCents: 50000 })];
    const transactions = [
      tx({ type: 'income', amountCents: 20000, occurredOn: '2026-09-10' }),
      tx({ type: 'income', amountCents: 40000, occurredOn: '2026-10-02' }),
      tx({ amountCents: 10000, occurredOn: '2026-11-01' }),
    ];
    const series = computeAssetTrendSeries({
      accounts,
      transactions,
      currentMonthKey: '2026-11',
      range: '12m',
    });
    const byKey = new Map(series.points.map((p) => [p.monthKey, p]));
    expect(byKey.get('2026-08')!.netWorthCents).toBe(0);
    expect(byKey.get('2026-09')!.netWorthCents).toBe(20000);
    expect(byKey.get('2026-10')!.netWorthCents).toBe(60000);
    expect(byKey.get('2026-11')!.netWorthCents).toBe(50000);
  });

  it('转账两端与还款两端回放：内部搬运不改净资产，还款降负债降资产', () => {
    // 当前：钱包 300、招商卡 500、信用卡 0。
    // 11 月：钱包→招商卡转 200（净资产不变）；招商卡还信用卡 100（资产与负债同降）。
    // 10 月：信用卡支出 100（形成欠款）。
    // → 10 月末：钱包 500、招商卡 400、信用卡欠 100：净 800、总资产 900、总负债 100。
    const accounts = [
      makeAccount({ id: 'acc_a', balanceCents: 30000 }),
      makeAccount({ id: 'acc_b', name: '招商卡', category: 'bank', templateType: 'funds', balanceCents: 50000 }),
      makeAccount({
        id: 'acc_c',
        name: '信用卡',
        kind: 'liability',
        templateType: 'credit',
        category: 'credit',
        balanceCents: 0,
      }),
    ];
    const transactions = [
      tx({ amountCents: 10000, accountId: 'acc_c', occurredOn: '2026-10-02' }),
      tx({
        type: 'transfer',
        amountCents: 20000,
        accountId: 'acc_a',
        toAccountId: 'acc_b',
        occurredOn: '2026-11-05',
      }),
      tx({
        type: 'repayment',
        amountCents: 10000,
        accountId: 'acc_c',
        toAccountId: 'acc_b',
        occurredOn: '2026-11-08',
      }),
    ];
    const series = computeAssetTrendSeries({
      accounts,
      transactions,
      currentMonthKey: '2026-11',
      range: '6m',
    });
    const nov = series.points[5]!;
    expect(nov.netWorthCents).toBe(80000);
    expect(nov.totalAssetsCents).toBe(80000);
    expect(nov.totalLiabilitiesCents).toBe(0);
    const oct = series.points[4]!;
    expect(oct.netWorthCents).toBe(80000);
    expect(oct.totalAssetsCents).toBe(90000);
    expect(oct.totalLiabilitiesCents).toBe(10000);
  });

  it('归档与双关账户全程剔除；all 范围从最早流水月起', () => {
    const accounts = [
      makeAccount({ id: 'acc_a', balanceCents: 10000 }),
      makeAccount({ id: 'acc_arch', balanceCents: 999900, isArchived: true }),
      makeAccount({
        id: 'acc_off',
        balanceCents: 888800,
        includeInNetWorth: false,
        includeInTotalAssets: false,
      }),
    ];
    const transactions = [
      tx({ type: 'income', amountCents: 10000, occurredOn: '2025-03-01' }),
      tx({ accountId: 'acc_arch', amountCents: 500000, occurredOn: '2025-04-01' }),
      tx({ accountId: 'acc_off', amountCents: 500000, occurredOn: '2025-05-01' }),
    ];
    const series = computeAssetTrendSeries({
      accounts,
      transactions,
      currentMonthKey: '2026-11',
      range: 'all',
    });
    expect(series.earliestMonthKey).toBe('2025-03');
    expect(series.points[0]!.monthKey).toBe('2025-03');
    expect(series.points).toHaveLength(21); // 2025-03 .. 2026-11
    // 剔除账户的流水不影响任何点
    for (const point of series.points) {
      expect(point.netWorthCents).toBe(10000);
    }
  });

  it('无流水时各月恒等于锚点汇总；月区间生成含两端且拒绝倒序', () => {
    const accounts = [makeAccount({ balanceCents: 12345 })];
    const series = computeAssetTrendSeries({
      accounts,
      transactions: [],
      currentMonthKey: '2026-02',
      range: '6m',
    });
    expect(series.earliestMonthKey).toBeNull();
    expect(series.points.map((p) => p.monthKey)).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    for (const point of series.points) {
      expect(point.netWorthCents).toBe(12345);
    }
    expect(buildMonthKeyRange('2026-03', '2026-01')).toEqual([]);
  });

  it('回归：存在未来月份流水时先从锚点回滚未来增量，再计算当月及历史月末余额', () => {
    // 当前真实锚点余额 1500 元，包含一笔未来月份 2026-12 的预记收入 500 元与 2026-11 的收入 1000 元
    // 则 2026-11 当月实际应为 1000 元，2026-10 月末应为 0 元
    const accounts = [makeAccount({ id: 'acc_a', balanceCents: 150_000 })];
    const transactions = [
      tx({ type: 'income', amountCents: 100_000, occurredOn: '2026-11-10' }),
      tx({ type: 'income', amountCents: 50_000, occurredOn: '2026-12-05' }),
    ];
    const series = computeAssetTrendSeries({
      accounts,
      transactions,
      currentMonthKey: '2026-11',
      range: '6m',
    });
    const byKey = new Map(series.points.map((p) => [p.monthKey, p]));
    expect(byKey.get('2026-11')!.netWorthCents).toBe(100_000);
    expect(byKey.get('2026-10')!.netWorthCents).toBe(0);
    // 顶部实时 current 仍展示真实当前锚点余额
    expect(series.current.netWorthCents).toBe(150_000);
  });

  it('平账与期初调账（adjustment）参与月末逆推回放，还原调账前历史月末余额', () => {
    // 2026-10 开户期初 +1000 元，2026-11 平账调增 +200 元，当前余额 1200 元
    // 逆推后：2026-11 = 1200 元，2026-10 = 1000 元，2026-09 = 0 元
    const accounts = [makeAccount({ id: 'acc_a', balanceCents: 120_000 })];
    const transactions = [
      tx({
        type: 'adjustment',
        amountCents: 100_000,
        adjustmentDeltaCents: 100_000,
        occurredOn: '2026-10-05',
      }),
      tx({
        type: 'adjustment',
        amountCents: 20_000,
        adjustmentDeltaCents: 20_000,
        occurredOn: '2026-11-12',
      }),
    ];
    const series = computeAssetTrendSeries({
      accounts,
      transactions,
      currentMonthKey: '2026-11',
      range: '6m',
    });
    const byKey = new Map(series.points.map((p) => [p.monthKey, p]));
    expect(byKey.get('2026-11')!.netWorthCents).toBe(120_000);
    expect(byKey.get('2026-10')!.netWorthCents).toBe(100_000);
    expect(byKey.get('2026-09')!.netWorthCents).toBe(0);
  });
});