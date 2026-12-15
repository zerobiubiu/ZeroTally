import { describe, expect, it } from 'vitest';
import {
  collectUpcomingDueReminders,
  formatDueReminderMessage,
  nextDueDate,
} from './rules/due-reminder-rules';

describe('到期日推算', () => {
  it('nextDueDate 含今天，已过滚下月，短月不污染后续月份', () => {
    expect(nextDueDate(15, '2026-11-15')).toBe('2026-11-15');
    expect(nextDueDate(15, '2026-11-16')).toBe('2026-12-15');
    expect(nextDueDate(31, '2026-02-10')).toBe('2026-02-28');
    expect(nextDueDate(30, '2026-12-31')).toBe('2027-01-30');
    expect(() => nextDueDate(15, 'bad')).toThrow('非法日期');
  });
});

describe('预排提醒与单条聚合通知文案', () => {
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

  it('预排未来三个月，仅 credit/debt/lent 且提前天数>0 的未归档账户，同日合并一条', () => {
    const groups = collectUpcomingDueReminders(accounts, '2026-11-12');
    expect(groups.map((g) => g.remindDate)).toEqual(['2026-11-12', '2026-12-12', '2027-01-12']);
    expect(groups[0]!.hits.map((h) => h.accountId)).toEqual(['acc_credit', 'acc_debt', 'acc_lent']);
    expect(groups[0]!.hits[2]!.kind).toBe('collection');
    // 提醒日已过的当月不再排
    expect(collectUpcomingDueReminders(accounts, '2026-11-13')[0]!.remindDate).toBe('2026-12-12');
  });

  it('31 号到期账户跨短月仍按原始日推算；提醒日可落在上个月', () => {
    const at = (repaymentDay: number, reminderDaysBefore: number, today: string) =>
      collectUpcomingDueReminders(
        [{ ...accounts[0]!, repaymentDay, reminderDaysBefore }],
        today
      ).map((g) => g.remindDate);
    expect(at(31, 2, '2026-02-01')).toEqual(['2026-02-26', '2026-03-29', '2026-04-28']);
    expect(at(2, 3, '2026-11-29')).toEqual(['2026-11-29', '2026-12-30', '2027-01-30']);
  });

  it('聚合为单条文案（避免 N 条通知轰炸）', () => {
    const [group] = collectUpcomingDueReminders(accounts, '2026-11-12');
    expect(formatDueReminderMessage(group!.hits)).toBe(
      '招行信用卡 还款日临近（11月15日）；张三借款 还款日临近（11月15日）；借给李四 收款日临近（11月15日）'
    );
  });

  it('回归：投资理财固定存款配置提前天数后生成单次到期提醒并纳入聚合文案', () => {
    const depositAccount = {
      id: 'acc_deposit',
      name: '工行三年定存',
      templateType: 'investment' as const,
      repaymentDay: null,
      reminderDaysBefore: 5,
      depositStartDate: '2024-01-15',
      depositTermMonths: 36,
      interestRateBp: 275,
      isArchived: false,
    };
    const groups = collectUpcomingDueReminders([depositAccount], '2026-12-01');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.remindDate).toBe('2027-01-10');
    expect(groups[0]!.hits).toEqual([
      {
        accountId: 'acc_deposit',
        accountName: '工行三年定存',
        kind: 'maturity',
        dueDate: '2027-01-15',
      },
    ]);
    expect(formatDueReminderMessage(groups[0]!.hits)).toBe(
      '工行三年定存 定期存款到期临近（1月15日）'
    );
    // 已过提醒日不再安排
    expect(collectUpcomingDueReminders([depositAccount], '2027-01-11')).toEqual([]);
  });
});
