import { describe, expect, it } from 'vitest';
import { shiftIsoDate } from '../../shared/date/date';
import {
  addMonthsClamped,
  allocateRepaymentToCycles,
  billingCycleForStatementDate,
  billingStatementDateForOccurrence,
  dueDateForBillingCycle,
  enumerateBillingCycles,
  formatStatementDayRuleLabel,
  shiftStatementDate,
  statementDateForMonth,
} from './rules/billing-cycle-rules';

describe('信用账期归属规则（出账日当天消费归下一期）', () => {
  it('普通日归当月出账期，出账日当天归下一期', () => {
    // 出账日 20：11-19 消费 → 11-20 出账；11-20 当天 → 12-20 出账（下一期）
    expect(billingStatementDateForOccurrence(20, '2026-11-19')).toBe('2026-11-20');
    expect(billingStatementDateForOccurrence(20, '2026-11-20')).toBe('2026-12-20');
    expect(billingStatementDateForOccurrence(20, '2026-11-21')).toBe('2026-12-20');
    expect(billingStatementDateForOccurrence(20, '2026-12-19')).toBe('2026-12-20');
  });

  it('跨年：12 月出账日当天消费归次年 1 月账期', () => {
    expect(billingStatementDateForOccurrence(20, '2026-12-20')).toBe('2027-01-20');
    expect(billingStatementDateForOccurrence(20, '2026-12-31')).toBe('2027-01-20');
    expect(billingStatementDateForOccurrence(20, '2027-01-01')).toBe('2027-01-20');
  });

  it('短月钳制：出账日 31 在 2 月按当月最后一天，钳制日当天仍归下一期', () => {
    expect(statementDateForMonth(2026, 1, 31)).toBe('2026-02-28');
    expect(statementDateForMonth(2028, 1, 31)).toBe('2028-02-29');
    expect(statementDateForMonth(2026, 3, 31)).toBe('2026-04-30');
    // 2026-02-28（钳制出账日）当天消费 → 下一期 2026-03-31
    expect(billingStatementDateForOccurrence(31, '2026-02-28')).toBe('2026-03-31');
    expect(billingStatementDateForOccurrence(31, '2026-02-27')).toBe('2026-02-28');
    // 闰年 2028-02-29 当天 → 2028-03-31
    expect(billingStatementDateForOccurrence(31, '2028-02-29')).toBe('2028-03-31');
  });

  it('账期区间为 [上一出账日, 本出账日前一天]，与归属函数逐日一致', () => {
    const cycle = billingCycleForStatementDate(20, '2026-12-20', '2026-11-30');
    expect(cycle.startDate).toBe('2026-11-20');
    expect(cycle.endDate).toBe('2026-12-19');
    expect(cycle.issued).toBe(false);

    const issued = billingCycleForStatementDate(20, '2026-11-20', '2026-11-30');
    expect(issued.startDate).toBe('2026-10-20');
    expect(issued.issued).toBe(true);

    // 3 月期起点 = 2 月钳制出账日（02-28）当天
    const march = billingCycleForStatementDate(31, '2026-03-31', '2026-03-01');
    expect(march.startDate).toBe('2026-02-28');
    expect(march.endDate).toBe('2026-03-30');

    // 归属函数与区间必须互相印证，覆盖普通日与 29-31 号出账日的全年每一天
    for (const day of [1, 20, 29, 30, 31]) {
      for (let date = '2027-12-25'; date <= '2029-01-05'; date = shiftIsoDate(date, 1)) {
        const statement = billingStatementDateForOccurrence(day, date);
        const owner = billingCycleForStatementDate(day, statement, date);
        expect(date >= owner.startDate && date <= owner.endDate).toBe(true);
      }
    }
  });

  it('切换账期按原始出账日重新落地，不被短月钳制带偏', () => {
    expect(shiftStatementDate(31, '2026-02-28', 1)).toBe('2026-03-31');
    expect(shiftStatementDate(31, '2026-12-31', -2)).toBe('2026-10-31');
    expect(shiftStatementDate(20, '2026-12-20', 1)).toBe('2027-01-20');
  });

  it('addMonthsClamped 月末钳制与非法输入', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-02-28', 1)).toBe('2026-03-28');
    expect(addMonthsClamped('2026-12-20', 1)).toBe('2027-01-20');
    expect(addMonthsClamped('2026-01-20', -1)).toBe('2025-12-20');
    expect(() => addMonthsClamped('2026-02-30', 1)).toThrow('非法日期');
    expect(() => billingStatementDateForOccurrence(0, '2026-11-01')).toThrow('1-31');
    expect(() => billingStatementDateForOccurrence(20, 'bad')).toThrow('非法消费日期');
  });

  it('enumerateBillingCycles 从最早消费期枚举到当前未出账期', () => {
    const cycles = enumerateBillingCycles(20, '2026-11-30', '2026-10-25');
    expect(cycles.map((c) => c.statementDate)).toEqual(['2026-11-20', '2026-12-20']);
    expect(cycles[0]!.issued).toBe(true);
    expect(cycles[1]!.issued).toBe(false);

    // 无消费仅返回当前期
    expect(enumerateBillingCycles(20, '2026-11-30', null).map((c) => c.statementDate)).toEqual([
      '2026-12-20',
    ]);

    // 回归：最早消费日期位于未来账期时直接返回当前期，避免 1200 期死循环
    expect(
      enumerateBillingCycles(20, '2026-11-30', '2027-03-10').map((c) => c.statementDate)
    ).toEqual(['2026-12-20']);
  });

  it('rule=current：出账日当天消费计入本期、次日计入下一期，短月区间无缝衔接', () => {
    // 出账日 20，rule='current'：11-20 仍归 11-20 本期，11-21 归 12-20 下一期
    expect(billingStatementDateForOccurrence(20, '2026-11-20', 'current')).toBe('2026-11-20');
    expect(billingStatementDateForOccurrence(20, '2026-11-21', 'current')).toBe('2026-12-20');

    // 区间为 [上一出账日次日, 本出账日]；在出账日当天仍为未出账（本期），次日转已出账
    const onStmtDay = billingCycleForStatementDate(20, '2026-11-20', '2026-11-20', 'current');
    expect(onStmtDay).toEqual({
      statementDate: '2026-11-20',
      startDate: '2026-10-21',
      endDate: '2026-11-20',
      issued: false,
    });
    const nextDay = billingCycleForStatementDate(20, '2026-11-20', '2026-11-21', 'current');
    expect(nextDay.issued).toBe(true);

    // 31 号出账日在短月无缝衔接：2 月 02-01..02-28，3 月 03-01..03-31
    const feb = billingCycleForStatementDate(31, '2026-02-28', '2026-03-10', 'current');
    const mar = billingCycleForStatementDate(31, '2026-03-31', '2026-03-10', 'current');
    expect(feb.startDate).toBe('2026-02-01');
    expect(feb.endDate).toBe('2026-02-28');
    expect(mar.startDate).toBe('2026-03-01');
    expect(mar.endDate).toBe('2026-03-31');
    expect(shiftIsoDate(feb.endDate, 1)).toBe(mar.startDate);

    expect(formatStatementDayRuleLabel('next')).toBe('出账日当天消费计入下一期');
    expect(formatStatementDayRuleLabel('current')).toBe('出账日当天消费计入本期');

    // 还款日推导：还款日 > 出账日落同月，否则落次月
    expect(dueDateForBillingCycle('2026-11-05', 25)).toBe('2026-11-25');
    expect(dueDateForBillingCycle('2026-11-20', 10)).toBe('2026-12-10');
    expect(dueDateForBillingCycle('2026-11-20', null)).toBeNull();
  });
});

describe('还款抵扣规则（指定账期优先，其余最早账期优先）', () => {
  const cycles = [
    { statementDate: '2026-12-20', netCents: 40000 },
    { statementDate: '2026-10-20', netCents: 30000 },
    { statementDate: '2026-11-20', netCents: 50000 },
  ];

  it('未指定账期的还款从最早账期开始抵扣', () => {
    const result = allocateRepaymentToCycles(cycles, 60000);
    expect(result.map((c) => c.statementDate)).toEqual([
      '2026-10-20',
      '2026-11-20',
      '2026-12-20',
    ]);
    // 三期共 1200 元、现欠 600 元：已还 600 先清 10 月 300，再抵 11 月 300
    expect(result.map((c) => c.remainingCents)).toEqual([0, 20000, 40000]);
  });

  it('指定账期的还款只抵该期，其余期不受影响', () => {
    // 指定还清 12 月期 400 元，现欠 800 元
    const result = allocateRepaymentToCycles(cycles, 80000, { '2026-12-20': 40000 });
    expect(result.map((c) => c.remainingCents)).toEqual([30000, 50000, 0]);
    // 超出该期净额的部分回落到最早账期；已失效的账期标记不计
    const over = allocateRepaymentToCycles(cycles, 70000, {
      '2026-12-20': 50000,
      '2020-01-01': 999,
    });
    expect(over.map((c) => c.remainingCents)).toEqual([20000, 50000, 0]);
  });

  it('欠款大于各期净额合计：各期按全额净额显示剩余（差额来自期初欠款，不归属任何期）', () => {
    const result = allocateRepaymentToCycles(cycles, 500000);
    expect(result.map((c) => c.remainingCents)).toEqual([30000, 50000, 40000]);
  });

  it('无欠款全部清零；负净额期不占用额度', () => {
    expect(allocateRepaymentToCycles(cycles, 0).every((c) => c.remainingCents === 0)).toBe(true);
    const withRefund = [
      { statementDate: '2026-10-20', netCents: -5000 },
      { statementDate: '2026-11-20', netCents: 20000 },
    ];
    const result = allocateRepaymentToCycles(withRefund, 10000);
    expect(result[0]!.remainingCents).toBe(0);
    expect(result[1]!.remainingCents).toBe(10000);
  });

  it('短月出账日传入原始 statementDay 时，还款日不会误提前整月到出账当天', () => {
    // statementDay=31, repaymentDay=30：正常为次月 30 日；2 月出账日钳制为 02-28，应仍为 03-30
    expect(dueDateForBillingCycle('2026-02-28', 30, 31)).toBe('2026-03-30');
    // statementDay=31, repaymentDay=31：小月出账日钳制为 04-30，应仍为次月 05-31
    expect(dueDateForBillingCycle('2026-04-30', 31, 31)).toBe('2026-05-31');
    // statementDay=5, repaymentDay=25：同月还款保持不变
    expect(dueDateForBillingCycle('2026-02-05', 25, 5)).toBe('2026-02-25');
  });
});
