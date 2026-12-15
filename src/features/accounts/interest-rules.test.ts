import { describe, expect, it } from 'vitest';
import {
  computeDailySimpleInterestCents,
  computeDepositInterestCents,
  countAccrualDays,
  depositMaturityDate,
  formatAnnualRatePercent,
  isFixedDeposit,
} from './rules/interest-rules';

describe('欠款 / 借出按日单利（实际天数/365，四舍五入到分）', () => {
  it('双端含当日计天；起息日前应计为 0', () => {
    expect(countAccrualDays('2026-01-01', '2026-01-01')).toBe(1);
    expect(countAccrualDays('2026-01-01', '2026-12-31')).toBe(365);
    expect(countAccrualDays('2026-01-01', '2025-12-31')).toBe(0);
  });

  it('整年单利：本金 10000 元 × 3.60% × 365/365 = 360 元', () => {
    expect(
      computeDailySimpleInterestCents({
        balanceCents: 1_000_000,
        kind: 'lent',
        flows: [],
        interestRateBp: 360,
        interestStartDate: '2026-01-01',
        asOfIso: '2026-12-31',
      })
    ).toBe(36000);
  });

  it('跨年按实际天数：2026-12-31 → 2027-01-01 共 2 天', () => {
    expect(
      computeDailySimpleInterestCents({
        balanceCents: 1_000_000,
        kind: 'lent',
        flows: [],
        interestRateBp: 365,
        interestStartDate: '2026-12-31',
        asOfIso: '2027-01-01',
      })
    ).toBe(200); // 10000 元 × 3.65% × 2/365 = 2 元
  });

  it('无息 / 缺起息日 / 零本金 / 截止日早于起息日均为 0；负债本金取绝对值', () => {
    const base = { balanceCents: 1_000_000, kind: 'lent' as const, flows: [], interestStartDate: '2026-01-01', asOfIso: '2026-06-01' };
    expect(computeDailySimpleInterestCents({ ...base, interestRateBp: 0 })).toBe(0);
    expect(computeDailySimpleInterestCents({ ...base, interestRateBp: null })).toBe(0);
    expect(
      computeDailySimpleInterestCents({ ...base, interestRateBp: 360, interestStartDate: null })
    ).toBe(0);
    expect(
      computeDailySimpleInterestCents({ ...base, interestRateBp: 360, balanceCents: 0 })
    ).toBe(0);
    expect(
      computeDailySimpleInterestCents({ ...base, interestRateBp: 360, asOfIso: '2025-12-31' })
    ).toBe(0);
    expect(
      computeDailySimpleInterestCents({
        balanceCents: -1_000_000,
        kind: 'debt',
        flows: [],
        interestRateBp: 360,
        interestStartDate: '2026-01-01',
        asOfIso: '2026-12-31',
      })
    ).toBe(36000);
  });

  it('中途还款 / 追加只影响变动当日及之后，历史利息不被重算', () => {
    const base = {
      kind: 'lent' as const,
      interestRateBp: 365,
      interestStartDate: '2026-01-01',
      asOfIso: '2026-01-20',
    };
    // 10000 元 × 10 天 + 5000 元 × 10 天，年化 3.65% → 10 + 5 元
    expect(
      computeDailySimpleInterestCents({
        ...base,
        balanceCents: 500_000,
        flows: [{ occurredOn: '2026-01-11', deltaCents: -500_000 }],
      })
    ).toBe(1500);
    // 欠款方向同理；起息日当天及之前的变动不产生分段
    expect(
      computeDailySimpleInterestCents({
        ...base,
        kind: 'debt',
        balanceCents: -500_000,
        flows: [
          { occurredOn: '2025-12-01', deltaCents: -1_000_000 },
          { occurredOn: '2026-01-11', deltaCents: 500_000 },
        ],
      })
    ).toBe(1500);
  });

  it('入账后起息日顺延到次日，当天不再重复计息', () => {
    expect(
      computeDailySimpleInterestCents({
        balanceCents: 1_100_000,
        kind: 'lent',
        flows: [],
        interestRateBp: 1000,
        interestStartDate: '2026-12-01',
        asOfIso: '2026-11-30',
      })
    ).toBe(0);
  });
});

describe('投资理财固定存款（整期计息：本金×年利率×存期/12）', () => {
  it('到期日 = 起存日 + 存期月（月末钳制）', () => {
    expect(depositMaturityDate('2026-01-15', 12)).toBe('2027-01-15');
    expect(depositMaturityDate('2026-01-31', 1)).toBe('2026-02-28');
    expect(depositMaturityDate('2028-01-31', 1)).toBe('2028-02-29');
    expect(depositMaturityDate('2026-08-31', 6)).toBe('2027-02-28');
    expect(() => depositMaturityDate('2026-01-31', 0)).toThrow('存期');
  });

  it('整年 / 半年到期利息，四舍五入到分；未到期同口径整期展示', () => {
    // 10000 元 × 2.50% × 12/12 = 250 元
    expect(
      computeDepositInterestCents({ principalCents: 1_000_000, interestRateBp: 250, depositTermMonths: 12 })
    ).toBe(25000);
    // 10000 元 × 2.50% × 6/12 = 125 元
    expect(
      computeDepositInterestCents({ principalCents: 1_000_000, interestRateBp: 250, depositTermMonths: 6 })
    ).toBe(12500);
    // 12345.67 元 × 1.80% × 3/12 = 55.555515 → 55.56 元（四舍五入）
    expect(
      computeDepositInterestCents({ principalCents: 1_234_567, interestRateBp: 180, depositTermMonths: 3 })
    ).toBe(5556);
  });

  it('无息 / 未设存期回退为 0；三要素齐备才视为固定存款', () => {
    expect(
      computeDepositInterestCents({ principalCents: 1_000_000, interestRateBp: 0, depositTermMonths: 12 })
    ).toBe(0);
    expect(
      computeDepositInterestCents({ principalCents: 1_000_000, interestRateBp: 250, depositTermMonths: null })
    ).toBe(0);
    expect(
      isFixedDeposit({ depositTermMonths: 12, depositStartDate: '2026-01-01', interestRateBp: 250 })
    ).toBe(true);
    expect(
      isFixedDeposit({ depositTermMonths: null, depositStartDate: '2026-01-01', interestRateBp: 250 })
    ).toBe(false);
    expect(
      isFixedDeposit({ depositTermMonths: 12, depositStartDate: null, interestRateBp: 250 })
    ).toBe(false);
    expect(
      isFixedDeposit({ depositTermMonths: 12, depositStartDate: '2026-01-01', interestRateBp: null })
    ).toBe(false);
    // 无息但三要素齐备仍视为固定存款（到期利息 0）
    expect(
      isFixedDeposit({ depositTermMonths: 12, depositStartDate: '2026-01-01', interestRateBp: 0 })
    ).toBe(true);
  });

  it('年利率基点展示为百分比', () => {
    expect(formatAnnualRatePercent(350)).toBe('3.50%');
    expect(formatAnnualRatePercent(0)).toBe('0.00%');
    expect(formatAnnualRatePercent(10000)).toBe('100.00%');
  });

  it('回归：固定存款负余额不计息，且超大本金采用 BigInt 四舍五入无精度溢出', () => {
    expect(
      computeDepositInterestCents({ principalCents: -500_000, interestRateBp: 300, depositTermMonths: 12 })
    ).toBe(0);
    // 999_999_999.99 元（MAX_AMOUNT_CENTS）× 100.00% × 600 月 / 12 = 99_999_999_999 × 50 = 4_999_999_999_950 分
    expect(
      computeDepositInterestCents({
        principalCents: 99_999_999_999,
        interestRateBp: 10000,
        depositTermMonths: 600,
      })
    ).toBe(4_999_999_999_950);
    // 欠款/借出大本金按日单利 BigInt 精度精确到分
    expect(
      computeDailySimpleInterestCents({
        balanceCents: 99_999_999_999,
        kind: 'lent',
        flows: [],
        interestRateBp: 365,
        interestStartDate: '2026-01-01',
        asOfIso: '2026-12-31',
      })
    ).toBe(3_650_000_000);
  });
});
