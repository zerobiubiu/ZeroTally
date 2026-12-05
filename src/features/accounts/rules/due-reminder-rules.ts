/**
 * 账户到期（还款日 / 收款日 / 固定存款到期日）提前提醒纯规则。
 * 口径：提醒日 = 到期日 − 提前天数（短月按当月最后一天钳制）；提前 0 天表示不提醒。
 */
import { isValidIsoDate, shiftIsoDate } from '../../../shared/date/date';
import { addMonthsClamped, shiftStatementDate, statementDateForMonth } from './billing-cycle-rules';
import { depositMaturityDate, isFixedDeposit } from './interest-rules';

/** 下一个到期日（YYYY-MM-DD，今天 <= 到期日则含今天） */
export function nextDueDate(repaymentDay: number, todayIso: string): string {
  if (!isValidIsoDate(todayIso)) {
    throw new Error(`非法日期：${todayIso}`);
  }
  const year = Number(todayIso.slice(0, 4));
  const monthIndex = Number(todayIso.slice(5, 7)) - 1;
  const dueThisMonth = statementDateForMonth(year, monthIndex, repaymentDay);
  return dueThisMonth >= todayIso
    ? dueThisMonth
    : shiftStatementDate(repaymentDay, dueThisMonth, 1);
}

export interface DueReminderAccountInput {
  id: string;
  name: string;
  templateType: 'credit' | 'funds' | 'investment' | 'stored' | 'debt' | 'lent';
  repaymentDay: number | null;
  reminderDaysBefore: number | null;
  depositTermMonths?: number | null;
  depositStartDate?: string | null;
  interestRateBp?: number | null;
  isArchived: boolean;
}

export interface DueReminderHit {
  accountId: string;
  accountName: string;
  dueDate: string;
  kind: 'repayment' | 'collection' | 'maturity';
}

export interface DueReminderGroup {
  /** 应提醒日期（YYYY-MM-DD） */
  remindDate: string;
  hits: DueReminderHit[];
}

/** 预排的提醒月数：不打开 App 也能按期收到 */
export const DUE_REMINDER_HORIZON_MONTHS = 3;

/**
 * 预排未来提醒：
 * - 未归档且配置了还款 / 收款日与提前天数的 credit / debt / lent 账户；
 * - 未归档且满足固定存款三要素并配置提前天数的 investment 账户（到期日提前提醒）；
 * 按提醒日聚合（同日多账户合并一条），含今天，按日期升序。
 */
export function collectUpcomingDueReminders(
  accounts: readonly DueReminderAccountInput[],
  todayIso: string
): DueReminderGroup[] {
  if (!isValidIsoDate(todayIso)) {
    throw new Error(`非法日期：${todayIso}`);
  }
  const horizonEnd = addMonthsClamped(todayIso, DUE_REMINDER_HORIZON_MONTHS);
  const groups = new Map<string, DueReminderHit[]>();
  for (const acc of accounts) {
    if (acc.isArchived || !acc.reminderDaysBefore || acc.reminderDaysBefore <= 0) {
      continue;
    }
    if (acc.templateType === 'investment') {
      const term = acc.depositTermMonths ?? null;
      const start = acc.depositStartDate ?? null;
      const rate = acc.interestRateBp ?? null;
      if (!isFixedDeposit({ depositTermMonths: term, depositStartDate: start, interestRateBp: rate })) {
        continue;
      }
      const maturity = depositMaturityDate(start!, term!);
      const remindDate = shiftIsoDate(maturity, -acc.reminderDaysBefore);
      if (remindDate < todayIso || remindDate > horizonEnd) {
        continue;
      }
      const hits = groups.get(remindDate) ?? [];
      hits.push({
        accountId: acc.id,
        accountName: acc.name,
        dueDate: maturity,
        kind: 'maturity',
      });
      groups.set(remindDate, hits);
      continue;
    }
    if (
      acc.repaymentDay === null ||
      (acc.templateType !== 'credit' && acc.templateType !== 'debt' && acc.templateType !== 'lent')
    ) {
      continue;
    }
    const firstDue = nextDueDate(acc.repaymentDay, todayIso);
    for (let i = 0; i < DUE_REMINDER_HORIZON_MONTHS; i += 1) {
      const dueDate = shiftStatementDate(acc.repaymentDay, firstDue, i);
      const remindDate = shiftIsoDate(dueDate, -acc.reminderDaysBefore);
      if (remindDate < todayIso) {
        continue;
      }
      const hits = groups.get(remindDate) ?? [];
      hits.push({
        accountId: acc.id,
        accountName: acc.name,
        dueDate,
        kind: acc.templateType === 'lent' ? 'collection' : 'repayment',
      });
      groups.set(remindDate, hits);
    }
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([remindDate, hits]) => ({ remindDate, hits }));
}

/** 聚合为单条通知文案（避免多账户 N 条通知轰炸） */
export function formatDueReminderMessage(hits: readonly DueReminderHit[]): string {
  return hits
    .map((hit) => {
      const month = Number(hit.dueDate.slice(5, 7));
      const day = Number(hit.dueDate.slice(8, 10));
      const label =
        hit.kind === 'maturity'
          ? '定期存款到期临近'
          : hit.kind === 'collection'
            ? '收款日临近'
            : '还款日临近';
      return `${hit.accountName} ${label}（${month}月${day}日）`;
    })
    .join('；');
}
