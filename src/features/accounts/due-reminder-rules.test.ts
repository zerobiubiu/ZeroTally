import { describe, expect, it } from 'vitest';
import {
  collectDueRemindersForToday,
  formatDueReminderMessage,
  nextDueDate,
  nextDueReminderDate,
} from './due-reminder-rules';

describe('账户到期提醒纯规则（当月到期日 − 提前天数，已过滚下月，短月钳制）', () => {
  it('提醒日未到：返回当月提醒日', () => {
    // 还款日 15，提前 3 天 → 12 日；今天 10 日未过
    expect(nextDueReminderDate({ repaymentDay: 15, reminderDaysBefore: 3, todayIso: '2026-11-10' })).toBe(
      '2026-11-12'
    );
  });

  it('提醒日当天命中；已过则滚下月', () => {
    expect(nextDueReminderDate({ repaymentDay: 15, reminderDaysBefore: 3, todayIso: '2026-11-12' })).toBe(
      '2026-11-12'
    );
    expect(nextDueReminderDate({ repaymentDay: 15, reminderDaysBefore: 3, todayIso: '2026-11-13' })).toBe(
      '2026-12-12'
    );
  });

  it('跨年滚动与提前 0 天（到期日当天提醒）', () => {
    expect(nextDueReminderDate({ repaymentDay: 10, reminderDaysBefore: 7, todayIso: '2026-12-20' })).toBe(
      '2027-01-03'
    );
    expect(nextDueReminderDate({ repaymentDay: 15, reminderDaysBefore: 0, todayIso: '2026-11-15' })).toBe(
      '2026-11-15'
    );
    expect(nextDueReminderDate({ repaymentDay: 15, reminderDaysBefore: 0, todayIso: '2026-11-16' })).toBe(
      '2026-12-15'
    );
  });

  it('短月钳制：还款日 31 在 2 月按 28/29 日，再减提前天数', () => {
    expect(nextDueReminderDate({ repaymentDay: 31, reminderDaysBefore: 2, todayIso: '2026-02-01' })).toBe(
      '2026-02-26'
    );
    expect(nextDueReminderDate({ repaymentDay: 31, reminderDaysBefore: 2, todayIso: '2028-02-01' })).toBe(
      '2028-02-27'
    );
  });

  it('nextDueDate 含今天，已过滚下月', () => {
    expect(nextDueDate(15, '2026-11-15')).toBe('2026-11-15');
    expect(nextDueDate(15, '2026-11-16')).toBe('2026-12-15');
    expect(nextDueDate(31, '2026-02-10')).toBe('2026-02-28');
  });

  it('非法输入被拒绝', () => {
    expect(() => nextDueReminderDate({ repaymentDay: 15, reminderDaysBefore: 8, todayIso: '2026-11-10' })).toThrow(
      '0-7'
    );
    expect(() => nextDueReminderDate({ repaymentDay: 15, reminderDaysBefore: 1, todayIso: 'bad' })).toThrow(
      '非法日期'
    );
  });
});

describe('当日命中扫描与单条聚合通知文案', () => {
  const accounts = [
    {
      id: 'acc_credit',
      name: '招行信用卡',
      templateType: 'credit' as const,
      repaymentDay: 15,
      reminderDaysBefore: 3,
      isArchived: false,
    },
    {
      id: 'acc_debt',
      name: '张三借款',
      templateType: 'debt' as const,
      repaymentDay: 15,
      reminderDaysBefore: 3,
      isArchived: false,
    },
    {
      id: 'acc_lent',
      name: '借给李四',
      templateType: 'lent' as const,
      repaymentDay: 15,
      reminderDaysBefore: 3,
      isArchived: false,
    },
    {
      id: 'acc_off',
      name: '不提醒卡',
      templateType: 'credit' as const,
      repaymentDay: 15,
      reminderDaysBefore: 0,
      isArchived: false,
    },
    {
      id: 'acc_archived',
      name: '已归档卡',
      templateType: 'credit' as const,
      repaymentDay: 15,
      reminderDaysBefore: 3,
      isArchived: true,
    },
    {
      id: 'acc_funds',
      name: '储蓄卡',
      templateType: 'funds' as const,
      repaymentDay: null,
      reminderDaysBefore: null,
      isArchived: false,
    },
  ];

  it('仅 credit/debt/lent 且提前天数>0 的未归档账户命中当日', () => {
    const hits = collectDueRemindersForToday(accounts, '2026-11-12');
    expect(hits.map((h) => h.accountId)).toEqual(['acc_credit', 'acc_debt', 'acc_lent']);
    expect(hits[2]!.kind).toBe('collection');
    expect(collectDueRemindersForToday(accounts, '2026-11-13')).toEqual([]);
  });

  it('聚合为单条文案（避免 N 条通知轰炸）', () => {
    const hits = collectDueRemindersForToday(accounts, '2026-11-12');
    expect(formatDueReminderMessage(hits)).toBe(
      '招行信用卡 还款日临近（11月15日）；张三借款 还款日临近（11月15日）；借给李四 收款日临近（11月15日）'
    );
  });
});
