import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { getAccountById } from '../accounts/service';
import {
  buildMortgageSchedule,
  normalizeMortgageRateAdjustments,
  resolveMortgageAnnualRateBps,
  summarizeMortgageSchedule,
  validateMortgageRateAdjustmentsForSave,
} from './mortgage-rules';
import { updateMortgageRateAdjustments } from './service/mortgage-rate';
import { postMortgageInstallment } from './service/posting';
import { upsertRecurringPlan } from './service/plans';
import type { MortgageRateAdjustment, RecurringPlan } from './types';

function createMortgagePlan(overrides: Partial<RecurringPlan> = {}): RecurringPlan {
  return {
    id: 'plan_mortgage_test',
    name: '房贷',
    kind: 'mortgage',
    frequency: 'monthly',
    dayOfCycle: 15,
    amountCents: 0,
    accountId: DEFAULT_WALLET_ACCOUNT_ID,
    categoryId: 'cat_exp_food',
    autoPost: false,
    enabled: true,
    lastPostedPeriod: null,
    lastPostedDate: null,
    note: '',
    mortgage: {
      method: 'equal_installment',
      originalPrincipalCents: 100_000_000,
      remainingPrincipalCents: 100_000_000,
      annualRateBps: 420,
      totalMonths: 360,
      remainingMonths: 360,
      lastPaymentDate: '2026-11-15',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('recurring 房贷分段利率调整与历史对照', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    close();
  });

  it('规则层：按生效月份解析利率、分段计划本金守恒且降息总利息更少', () => {
    const adjustments: MortgageRateAdjustment[] = [
      { id: 'r1', effectiveFrom: '2027-01', annualRateBps: 300, note: '降息' },
      { id: 'r2', effectiveFrom: '2027-07', annualRateBps: 360, note: '回升' },
    ];
    expect(resolveMortgageAnnualRateBps(420, adjustments, '2026-12')).toBe(420);
    expect(resolveMortgageAnnualRateBps(420, adjustments, '2027-01')).toBe(300);
    expect(resolveMortgageAnnualRateBps(420, adjustments, '2027-06')).toBe(300);
    expect(resolveMortgageAnnualRateBps(420, adjustments, '2027-07')).toBe(360);
    expect(resolveMortgageAnnualRateBps(420, undefined, '2027-01')).toBe(420);

    const baseParams = {
      method: 'equal_installment' as const,
      remainingPrincipalCents: 10_000_000,
      annualRateBps: 420,
      remainingMonths: 24,
      dayOfCycle: 15,
      startFromIso: '2026-11-15',
    };
    const withoutAdjustment = buildMortgageSchedule(baseParams);
    const withAdjustment = buildMortgageSchedule({ ...baseParams, rateAdjustments: adjustments });

    expect(withAdjustment[0]!.dueOn).toBe('2026-12-15');
    expect(withAdjustment[0]!.paymentCents).toBe(withoutAdjustment[0]!.paymentCents);
    expect(withAdjustment[1]!.dueOn).toBe('2027-01-15');
    expect(withAdjustment[1]!.paymentCents).toBeLessThan(withoutAdjustment[1]!.paymentCents);
    expect(withAdjustment[7]!.paymentCents).toBeGreaterThan(withAdjustment[6]!.paymentCents);
    expect(withAdjustment.reduce((sum, item) => sum + item.principalCents, 0)).toBe(10_000_000);
    expect(withAdjustment[withAdjustment.length - 1]!.remainingPrincipalCents).toBe(0);
    expect(summarizeMortgageSchedule(withAdjustment).totalInterestCents).toBeLessThan(
      summarizeMortgageSchedule(withoutAdjustment).totalInterestCents
    );
  });

  it('规范化过滤损坏项并按生效月升序去重；保存校验拒绝重复月份与非法利率', () => {
    expect(
      normalizeMortgageRateAdjustments([
        { id: 'b', effectiveFrom: '2027-03', annualRateBps: 350, note: ' later ' },
        { id: 'a', effectiveFrom: '2027-01', annualRateBps: 300, note: 'first' },
        { id: 'dup', effectiveFrom: '2027-03', annualRateBps: 320, note: 'duplicate month' },
        { id: 'bad1', effectiveFrom: '2027-13', annualRateBps: 300, note: '' },
        { id: 'bad2', effectiveFrom: '2027-02', annualRateBps: -1, note: '' },
        { id: 'bad3', effectiveFrom: '2027-02', annualRateBps: 10_001, note: '' },
      ])
    ).toEqual([
      { id: 'a', effectiveFrom: '2027-01', annualRateBps: 300, note: 'first' },
      { id: 'dup', effectiveFrom: '2027-03', annualRateBps: 320, note: 'duplicate month' },
    ]);

    expect(() =>
      validateMortgageRateAdjustmentsForSave([
        { id: 'a', effectiveFrom: '2027-01', annualRateBps: 300, note: '' },
        { id: 'b', effectiveFrom: '2027-01', annualRateBps: 320, note: '' },
      ])
    ).toThrow('重复');
    expect(() =>
      validateMortgageRateAdjustmentsForSave([
        { id: 'a', effectiveFrom: '2027-01', annualRateBps: -5, note: '' },
      ])
    ).toThrow('年利率');
    expect(() =>
      validateMortgageRateAdjustmentsForSave([
        { id: 'a', effectiveFrom: '2027-01', annualRateBps: 300, note: 'x'.repeat(41) },
      ])
    ).toThrow('备注不能超过 40');
    expect(
      validateMortgageRateAdjustmentsForSave([
        { id: 'b', effectiveFrom: '2027-03', annualRateBps: 320, note: '' },
        { id: 'a', effectiveFrom: '2027-01', annualRateBps: 300, note: '' },
      ]).map((item) => item.effectiveFrom)
    ).toEqual(['2027-01', '2027-03']);
  });

  it('服务层：保存调整写入版本历史、更新计划月供，后续入账按生效月份新利率计息', async () => {
    const created = await upsertRecurringPlan(db, {
      ...createMortgagePlan(),
      id: undefined,
    });
    expect(created.mortgage?.rateAdjustments).toBeUndefined();

    const updated = await updateMortgageRateAdjustments(
      db,
      created.id,
      [{ id: 'rate_1', effectiveFrom: '2026-12', annualRateBps: 360, note: '降息' }],
      { todayIso: '2026-11-20', reason: 'LPR 下调' }
    );
    expect(updated.mortgage?.rateAdjustments).toHaveLength(1);
    expect(updated.mortgage?.planHistory).toHaveLength(1);
    expect(updated.mortgage?.planHistory?.[0]).toMatchObject({
      effectiveFrom: '2026-11',
      annualRateBps: 420,
      remainingMonths: 360,
      reason: 'LPR 下调',
    });
    const oldSummary = updated.mortgage!.planHistory![0]!;
    expect(updated.amountCents).toBeLessThan(oldSummary.nextPaymentCents);
    expect(oldSummary.totalInterestCents).toBeGreaterThan(0);

    // 2026-12 入账使用调整后的 3.60%
    const posted = await postMortgageInstallment(db, created.id, '2026-12-15');
    expect(posted.transaction.amountCents).toBe(updated.amountCents);
    expect(posted.transaction.note).toContain('房贷月供');
    expect(posted.plan.mortgage?.remainingMonths).toBe(359);
    expect(posted.plan.mortgage?.rateAdjustments).toHaveLength(1);

    // 再次保存同一方案不追加历史版本
    const same = await updateMortgageRateAdjustments(
      db,
      created.id,
      [{ id: 'rate_1', effectiveFrom: '2026-12', annualRateBps: 360, note: '降息' }],
      { todayIso: '2026-11-21' }
    );
    expect(same.mortgage?.planHistory).toHaveLength(1);

    // 再次调整：新增历史版本并按新调整后的 3.00% 入账
    const second = await updateMortgageRateAdjustments(
      db,
      created.id,
      [{ id: 'rate_2', effectiveFrom: '2027-01', annualRateBps: 300, note: '再降息' }],
      { todayIso: '2026-12-20', reason: '再次下调' }
    );
    expect(second.mortgage?.planHistory).toHaveLength(2);
    expect(second.mortgage?.planHistory?.[0]?.effectiveFrom).toBe('2026-12');
    const postedJan = await postMortgageInstallment(db, created.id, '2027-01-15');
    expect(postedJan.transaction.amountCents).toBeLessThan(posted.transaction.amountCents);

    // 删除计划或非法计划：调整报错
    await expect(
      updateMortgageRateAdjustments(db, 'missing', [], { todayIso: '2026-12-20' })
    ).rejects.toThrow('房贷计划不存在');
    await expect(
      updateMortgageRateAdjustments(
        db,
        created.id,
        [
          { id: 'a', effectiveFrom: '2027-02', annualRateBps: 300, note: '' },
          { id: 'b', effectiveFrom: '2027-02', annualRateBps: 310, note: '' },
        ],
        { todayIso: '2026-12-20' }
      )
    ).rejects.toThrow('重复');
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBeLessThan(0);
  });
});
