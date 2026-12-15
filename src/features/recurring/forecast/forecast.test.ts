import { describe, expect, it } from 'vitest';
import {
  buildCashflowForecast,
  buildPlanOccurrencesInMonth,
} from './rules';
import type { RecurringPlan } from '../types';

function plan(overrides: Partial<RecurringPlan>): RecurringPlan {
  return {
    id: 'plan_1',
    name: '计划',
    kind: 'fixed_expense',
    frequency: 'monthly',
    dayOfCycle: 10,
    amountCents: 10000,
    accountId: 'acc_wallet',
    categoryId: 'cat_exp_other',
    autoPost: false,
    enabled: true,
    lastPostedPeriod: null,
    lastPostedDate: null,
    note: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('recurring forecast 未来现金流、订阅与年度固定支出', () => {
  const todayIso = '2026-12-15';
  const plans: RecurringPlan[] = [
    plan({
      id: 'salary',
      name: '月薪',
      kind: 'salary',
      dayOfCycle: 10,
      amountCents: 2_000_000,
      lastPostedPeriod: '2026-12',
      createdAt: '2026-01-01T00:00:00.000Z',
    }),
    plan({
      id: 'rent',
      name: '房租',
      dayOfCycle: 5,
      amountCents: 300_000,
    }),
    plan({
      id: 'sub',
      name: '视频会员',
      dayOfCycle: 18,
      amountCents: 6800,
      isSubscription: true,
    }),
    plan({
      id: 'mortgage',
      name: '房贷',
      kind: 'mortgage',
      dayOfCycle: 15,
      amountCents: 0,
      mortgage: {
        method: 'equal_installment',
        originalPrincipalCents: 100_000_000,
        remainingPrincipalCents: 10_000_000,
        annualRateBps: 420,
        totalMonths: 360,
        remainingMonths: 12,
        lastPaymentDate: '2026-11-15',
        rateAdjustments: [
          { id: 'r1', effectiveFrom: '2027-01', annualRateBps: 300, note: '降息' },
        ],
      },
    }),
    plan({
      id: 'insurance',
      name: '车险',
      frequency: 'yearly',
      monthOfCycle: 6,
      dayOfCycle: 20,
      amountCents: 120_000,
    }),
    plan({
      id: 'quarterly',
      name: '季度服务费',
      frequency: 'quarterly',
      monthOfCycle: 1,
      dayOfCycle: 8,
      amountCents: 30_000,
    }),
    plan({
      id: 'disabled',
      name: '已停用',
      amountCents: 999_999,
      enabled: false,
    }),
    plan({
      id: 'midyear',
      name: '下半年计划',
      amountCents: 12_345,
      createdAt: '2026-07-01T00:00:00.000Z',
    }),
  ];

  it('生成 12 个月预测：跳过已入账周期，按月份计算房贷新利率与订阅支出', () => {
    const report = buildCashflowForecast({ plans, todayIso });
    expect(report.todayIso).toBe(todayIso);
    expect(report.months).toHaveLength(12);
    expect(report.months[0]?.monthKey).toBe('2026-12');
    expect(report.months[11]?.monthKey).toBe('2027-11');

    const dec = report.months[0]!;
    // 12 月工资已在 lastPostedPeriod 标记，不应重复预测
    expect(dec.items.some((item) => item.planId === 'salary')).toBe(false);
    expect(dec.items.some((item) => item.planId === 'disabled')).toBe(false);
    expect(dec.items.find((item) => item.planId === 'sub')).toMatchObject({
      kind: 'subscription',
      direction: 'expense',
      amountCents: 6800,
      occurredOn: '2026-12-18',
    });
    const decMortgage = dec.items.find((item) => item.planId === 'mortgage')!;
    expect(decMortgage.occurredOn).toBe('2026-12-15');

    const jan = report.months[1]!;
    expect(jan.monthKey).toBe('2027-01');
    expect(jan.incomeCents).toBe(2_000_000);
    const janMortgage = jan.items.find((item) => item.planId === 'mortgage')!;
    expect(janMortgage.amountCents).toBeLessThan(decMortgage.amountCents);
    expect(jan.items.find((item) => item.planId === 'quarterly')?.occurredOn).toBe('2027-01-08');

    const jun = report.months.find((month) => month.monthKey === '2027-06')!;
    expect(jun.items.find((item) => item.planId === 'insurance')?.occurredOn).toBe('2027-06-20');

    expect(report.totalIncomeCents).toBe(2_000_000 * 11);
    expect(report.totalExpenseCents).toBeGreaterThan(0);
    expect(report.totalNetCents).toBe(report.totalIncomeCents - report.totalExpenseCents);
    expect(report.months.at(-1)?.cumulativeNetCents).toBe(report.totalNetCents);
  });

  it('年度固定支出仅统计固定支出与房贷（含订阅，不含工资）且按创建月起算', () => {
    const report = buildCashflowForecast({ plans, todayIso });
    const annual = report.annualFixedExpense;
    expect(annual.year).toBe(2026);
    const byId = new Map(annual.items.map((item) => [item.planId, item]));

    expect(byId.has('salary')).toBe(false);
    expect(byId.has('disabled')).toBe(false);
    expect(byId.get('rent')).toMatchObject({ occurrences: 12, totalCents: 300_000 * 12 });
    expect(byId.get('sub')).toMatchObject({
      occurrences: 12,
      totalCents: 6800 * 12,
      isSubscription: true,
    });
    expect(byId.get('insurance')).toMatchObject({ occurrences: 1, totalCents: 120_000 });
    expect(byId.get('quarterly')).toMatchObject({ occurrences: 4, totalCents: 120_000 });
    expect(byId.get('midyear')).toMatchObject({ occurrences: 6, totalCents: 12_345 * 6 });
    expect(byId.get('mortgage')?.occurrences).toBe(1);
    expect(annual.totalCents).toBe(annual.items.reduce((sum, item) => sum + item.totalCents, 0));
  });

  it('单月发生项规则：已入账周期排除、当前月年度/季度过期显示今天、非法输入返回空', () => {
    const yearly = plan({
      id: 'yearly',
      frequency: 'yearly',
      monthOfCycle: 6,
      dayOfCycle: 20,
      amountCents: 5000,
    });
    expect(
      buildPlanOccurrencesInMonth({
        plan: yearly,
        monthKey: '2026-06',
        todayIso,
        excludePosted: true,
      })
    ).toEqual([
      {
        planId: 'yearly',
        name: '计划',
        kind: 'fixed_expense',
        direction: 'expense',
        amountCents: 5000,
        occurredOn: '2026-06-20',
      },
    ]);
    // 已过触发月且尚未入账：归到当前月今天，提醒补记
    expect(
      buildPlanOccurrencesInMonth({
        plan: yearly,
        monthKey: '2026-12',
        todayIso,
        excludePosted: true,
      }).map((item) => item.occurredOn)
    ).toEqual([todayIso]);
    // excludePosted=false 用于年度汇总，不会用今天兜底
    expect(
      buildPlanOccurrencesInMonth({
        plan: yearly,
        monthKey: '2026-12',
        todayIso,
        excludePosted: false,
      })
    ).toEqual([]);

    const posted = plan({ id: 'posted', lastPostedPeriod: '2026-12' });
    expect(
      buildPlanOccurrencesInMonth({
        plan: posted,
        monthKey: '2026-12',
        todayIso,
        excludePosted: true,
      })
    ).toEqual([]);
    expect(
      buildPlanOccurrencesInMonth({
        plan: posted,
        monthKey: '2026-12',
        todayIso,
        excludePosted: false,
      })
    ).toHaveLength(1);
    expect(
      buildPlanOccurrencesInMonth({
        plan: plan({ id: 'future', createdAt: '2027-03-01T00:00:00.000Z' }),
        monthKey: '2026-12',
        todayIso,
        excludePosted: true,
      })
    ).toEqual([]);
    expect(
      buildPlanOccurrencesInMonth({
        plan: plan({ id: 'bad-month' }),
        monthKey: '2026-13',
        todayIso,
        excludePosted: true,
      })
    ).toEqual([]);
  });

  it('支持周频率计划并限制预测范围为 1~24 个月', () => {
    const weekly = plan({
      id: 'weekly',
      frequency: 'weekly',
      dayOfCycle: 1,
      amountCents: 1000,
    });
    const report = buildCashflowForecast({
      plans: [weekly],
      todayIso,
      horizonMonths: 1,
    });
    expect(report.months).toHaveLength(1);
    const decItems = report.months[0]!.items;
    expect(decItems.length).toBeGreaterThan(0);
    expect(decItems.every((item) => item.occurredOn >= '2026-12-01')).toBe(true);
  });
});
