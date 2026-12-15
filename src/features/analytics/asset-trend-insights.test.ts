import { describe, expect, it } from 'vitest';
import type { Account } from '../accounts/types';
import {
  buildAssetTrendInsights,
  type AssetTrendPoint,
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

function point(overrides: Partial<AssetTrendPoint>): AssetTrendPoint {
  return {
    monthKey: '2026-11',
    label: '11月',
    isCurrent: true,
    netWorthCents: 100000,
    totalAssetsCents: 150000,
    totalLiabilitiesCents: 20000,
    ...overrides,
  };
}

describe('analytics 资产趋势洞察（增长率、负债率、月度归因）', () => {
  const accounts = [
    makeAccount({ id: 'acc_a', balanceCents: 120000, includeInNetWorth: true }),
    makeAccount({
      id: 'acc_c',
      name: '信用卡',
      kind: 'liability',
      templateType: 'credit',
      category: 'credit',
      balanceCents: -30000,
      includeInNetWorth: true,
    }),
    makeAccount({ id: 'acc_hidden', includeInNetWorth: false, includeInTotalAssets: false }),
  ];

  it('计算环比增长、资产负债率和收入/支出/退款/内部转账归因与残差', () => {
    const points: AssetTrendPoint[] = [
      point({
        monthKey: '2026-10',
        label: '10月',
        isCurrent: false,
        netWorthCents: 100000,
        totalAssetsCents: 150000,
        totalLiabilitiesCents: 20000,
      }),
      point({
        monthKey: '2026-11',
        label: '11月',
        netWorthCents: 120000,
        totalAssetsCents: 180000,
        totalLiabilitiesCents: 30000,
      }),
    ];
    const transactions: AssetTrendTransaction[] = [
      tx({ type: 'income', amountCents: 50000, occurredOn: '2026-11-01' }),
      tx({ type: 'expense', amountCents: 10000, occurredOn: '2026-11-02' }),
      tx({ type: 'refund', amountCents: 3000, occurredOn: '2026-11-03' }),
      tx({
        type: 'transfer',
        amountCents: 20000,
        accountId: 'acc_a',
        toAccountId: 'acc_c',
        occurredOn: '2026-11-04',
      }),
      // 非净资产账户的流水不计入归因
      tx({ type: 'expense', accountId: 'acc_hidden', amountCents: 8000, occurredOn: '2026-11-05' }),
      // 上月流水不影响本月
      tx({ type: 'income', amountCents: 9000, occurredOn: '2026-10-20' }),
    ];

    const report = buildAssetTrendInsights({ points, accounts, transactions });
    expect(Object.keys(report.months).sort()).toEqual(['2026-10', '2026-11']);

    const oct = report.months['2026-10']!;
    expect(oct.deltaCents).toBeNull();
    expect(oct.growthPercent).toBeNull();
    expect(oct.attribution).toBeNull();
    expect(oct.debtRatioPercent).toBe(13.3);

    const nov = report.months['2026-11']!;
    expect(nov.deltaCents).toBe(20000);
    expect(nov.growthPercent).toBe(20);
    // 30000/180000 = 16.666..% -> 16.7
    expect(nov.debtRatioPercent).toBe(16.7);
    expect(nov.attribution).toEqual({
      deltaCents: 20000,
      incomeCents: 50000,
      expenseCents: -10000,
      refundCents: 3000,
      transferCents: 0,
      adjustmentCents: 0,
      otherCents: 0,
      residualCents: -23000,
    });
  });

  it('基期净资产非正时增长率为 null，总资产为 0 时负债率为 null', () => {
    const points: AssetTrendPoint[] = [
      point({
        monthKey: '2026-09',
        label: '9月',
        isCurrent: false,
        netWorthCents: 0,
        totalAssetsCents: 0,
        totalLiabilitiesCents: 0,
      }),
      point({
        monthKey: '2026-10',
        label: '10月',
        isCurrent: false,
        netWorthCents: 5000,
        totalAssetsCents: 5000,
        totalLiabilitiesCents: 0,
      }),
      point({
        monthKey: '2026-11',
        label: '11月',
        isCurrent: true,
        netWorthCents: -2000,
        totalAssetsCents: 0,
        totalLiabilitiesCents: 2000,
      }),
      point({
        monthKey: '2026-12',
        label: '12月',
        isCurrent: true,
        netWorthCents: 1000,
        totalAssetsCents: 4000,
        totalLiabilitiesCents: 3000,
      }),
    ];
    const report = buildAssetTrendInsights({ points, accounts, transactions: [] });
    expect(report.months['2026-09']?.debtRatioPercent).toBeNull();
    expect(report.months['2026-10']?.growthPercent).toBeNull();
    expect(report.months['2026-11']?.growthPercent).toBe(-140);
    expect(report.months['2026-11']?.debtRatioPercent).toBeNull();
    expect(report.months['2026-12']?.growthPercent).toBeNull();
    expect(report.months['2026-12']?.debtRatioPercent).toBe(75);
  });

  it('内部资产转账不改变净资产，只统计参与净资产账户的一端（转出到未计入资产）', () => {
    const transferAccounts = [
      makeAccount({ id: 'acc_a' }),
      makeAccount({ id: 'acc_other', includeInNetWorth: false, includeInTotalAssets: false }),
    ];
    const report = buildAssetTrendInsights({
      points: [
        point({ monthKey: '2026-10', isCurrent: false, netWorthCents: 10000 }),
        point({ monthKey: '2026-11', isCurrent: true, netWorthCents: 7000 }),
      ],
      accounts: transferAccounts,
      transactions: [
        {
          type: 'transfer',
          amountCents: 3000,
          accountId: 'acc_a',
          toAccountId: 'acc_other',
          occurredOn: '2026-11-06',
        },
      ],
    });
    expect(report.months['2026-11']?.attribution).toMatchObject({
      transferCents: -3000,
      residualCents: 0,
    });
  });
});
