import { describe, expect, it } from 'vitest';
import {
  computeCreditCardCycleStatus,
  diffIsoDays,
  evaluateRecurringPostingWarnings,
  getPeriodKeyForDate,
  isPlanDueForDate,
  resolveSalaryPosting,
} from './rules';
import type { RecurringPlan } from './types';

function makePlan(overrides: Partial<RecurringPlan>): RecurringPlan {
  return {
    id: 'rec_1',
    name: '房租',
    kind: 'fixed_expense',
    frequency: 'monthly',
    dayOfCycle: 5,
    amountCents: 350_000,
    accountId: 'acc_bank',
    categoryId: 'cat_exp_housing',
    autoPost: true,
    enabled: true,
    lastPostedPeriod: null,
    lastPostedDate: null,
    note: '',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('recurring 周期规则、弹性月薪与信用卡还款日', () => {
  it('按周期键幂等判定是否到期', () => {
    expect(getPeriodKeyForDate('2026-11-27', 'monthly')).toBe('2026-11');
    expect(getPeriodKeyForDate('2026-11-27', 'quarterly')).toBe('2026-Q4');
    expect(getPeriodKeyForDate('2026-11-27', 'yearly')).toBe('2026');

    const plan = makePlan({ dayOfCycle: 10 });
    expect(isPlanDueForDate(plan, '2026-11-09')).toBe(false);
    expect(isPlanDueForDate(plan, '2026-11-10')).toBe(true);
    expect(isPlanDueForDate({ ...plan, lastPostedPeriod: '2026-11' }, '2026-11-15')).toBe(false);
    expect(isPlanDueForDate({ ...plan, lastPostedPeriod: '2026-11' }, '2026-12-10')).toBe(true);
  });

  it('弹性月薪支持提前/延时发放与当月扣款/补贴实时核算', () => {
    const salaryPlan = makePlan({
      name: '月薪',
      kind: 'salary',
      dayOfCycle: 10,
      amountCents: 1_500_000, // 15,000 元
      note: '税后基本',
    });

    const delayed = resolveSalaryPosting({
      plan: salaryPlan,
      adjustment: {
        occurredOn: '2026-11-12',
        deductionCents: 30_000, // 扣款 300
        bonusCents: 50_000, // 补贴 500
      },
    });
    expect(delayed.netAmountCents).toBe(1_520_000);
    expect(delayed.timingTag).toBe('delayed');
    expect(delayed.note).toContain('延时发放');
    expect(delayed.note).toContain('扣款');
    expect(delayed.note).toContain('加项');

    const early = resolveSalaryPosting({
      plan: salaryPlan,
      adjustment: {
        occurredOn: '2026-11-08',
        deductionCents: 0,
        bonusCents: 0,
      },
    });
    expect(early.timingTag).toBe('early');
    expect(early.netAmountCents).toBe(1_500_000);
  });

  it('信用卡账单日与还款日倒计时计算准确', () => {
    const status = computeCreditCardCycleStatus({ statementDay: 5, dueDay: 25 }, '2026-11-22');
    expect(status.daysUntilDue).toBe(3);
    expect(status.dueSoon).toBe(true);
    expect(status.daysUntilStatement).toBe(13); // 11-22 -> 12-05
    expect(diffIsoDays('2026-11-10', '2026-11-25')).toBe(15);
  });

  it('入账前提醒覆盖同月重复、超过还款日与本月已有同类支出', () => {
    const mortgage = makePlan({
      kind: 'mortgage',
      dayOfCycle: 20,
      lastPostedPeriod: null,
    });

    const overdue = evaluateRecurringPostingWarnings({
      plan: mortgage,
      todayIso: '2026-11-25',
      sameMonthExpenseCount: 1,
    });
    expect(overdue.map((item) => item.code)).toEqual(['past_due', 'same_month_expense']);

    const repeated = evaluateRecurringPostingWarnings({
      plan: { ...mortgage, lastPostedPeriod: '2026-11' },
      todayIso: '2026-11-20',
      sameMonthExpenseCount: 2,
    });
    expect(repeated.map((item) => item.code)).toEqual(['already_posted_period']);

    const creditCard = evaluateRecurringPostingWarnings({
      plan: { ...mortgage, kind: 'credit_card' },
      todayIso: '2026-11-25',
      sameMonthExpenseCount: 3,
    });
    expect(creditCard).toEqual([]);
  });

  it('每周周期键使用 ISO-8601 周历，避免同自然周内重复扣款与跨年双扣', () => {
    // 2026-01-05（周一）与 2026-01-08（周四）属同一 ISO 周 2026-W02
    expect(getPeriodKeyForDate('2026-01-05', 'weekly')).toBe('2026-W02');
    expect(getPeriodKeyForDate('2026-01-08', 'weekly')).toBe('2026-W02');
    // 2026-12-31（周四）与 2027-01-01（周五）属同一 ISO 周 2026-W53
    expect(getPeriodKeyForDate('2026-12-31', 'weekly')).toBe('2026-W53');
    expect(getPeriodKeyForDate('2027-01-01', 'weekly')).toBe('2026-W53');

    const weeklyMonday = makePlan({
      frequency: 'weekly',
      dayOfCycle: 1,
      lastPostedPeriod: '2026-W02',
    });
    expect(isPlanDueForDate(weeklyMonday, '2026-01-08')).toBe(false);
    expect(isPlanDueForDate(weeklyMonday, '2026-01-12')).toBe(true);
  });

  it('按季与按年周期遵循触发月份锚点，跨季/跨年首月不提前触发', () => {
    const yearlyMarch = makePlan({
      frequency: 'yearly',
      monthOfCycle: 3,
      dayOfCycle: 15,
      lastPostedPeriod: '2026',
    });
    expect(isPlanDueForDate(yearlyMarch, '2027-01-20')).toBe(false);
    expect(isPlanDueForDate(yearlyMarch, '2027-03-14')).toBe(false);
    expect(isPlanDueForDate(yearlyMarch, '2027-03-15')).toBe(true);

    const quarterlyMonth3 = makePlan({
      frequency: 'quarterly',
      monthOfCycle: 3,
      dayOfCycle: 10,
      lastPostedPeriod: '2026-Q1',
    });
    expect(isPlanDueForDate(quarterlyMonth3, '2026-04-15')).toBe(false);
    expect(isPlanDueForDate(quarterlyMonth3, '2026-06-10')).toBe(true);
  });
});
