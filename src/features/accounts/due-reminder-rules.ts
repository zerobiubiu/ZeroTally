/**
 * 账户到期（还款日 / 收款日）提前提醒纯规则。
 * 口径：提醒日 = 当月到期日 − 提前天数（到期日短月按当月最后一天钳制）；
 * 提醒日已过（< 今天）则滚动到下月；提前 0 天即到期日当天提醒。
 */
import { isValidIsoDate, shiftIsoDate } from '../../shared/date/date';
import { addMonthsClamped, statementDateForMonth } from './billing-cycle-rules';

/** 下一个应提醒日期（YYYY-MM-DD）；reminderDaysBefore=0 表示到期日当天 */
export function nextDueReminderDate(params: {
  repaymentDay: number;
  reminderDaysBefore: number;
  todayIso: string;
}): string {
  const { repaymentDay, reminderDaysBefore, todayIso } = params;
  if (!isValidIsoDate(todayIso)) {
    throw new Error(`非法日期：${todayIso}`);
  }
  if (!Number.isInteger(reminderDaysBefore) || reminderDaysBefore < 0 || reminderDaysBefore > 7) {
    throw new Error(`提前提醒天数须为 0-7：${reminderDaysBefore}`);
  }
  const year = Number(todayIso.slice(0, 4));
  const monthIndex = Number(todayIso.slice(5, 7)) - 1;
  const dueThisMonth = statementDateForMonth(year, monthIndex, repaymentDay);
  let remindDate = shiftIsoDate(dueThisMonth, -reminderDaysBefore);
  if (remindDate < todayIso) {
    remindDate = shiftIsoDate(addMonthsClamped(dueThisMonth, 1), -reminderDaysBefore);
  }
  return remindDate;
}

/** 下一个到期日（YYYY-MM-DD，今天 <= 到期日则含今天） */
export function nextDueDate(repaymentDay: number, todayIso: string): string {
  if (!isValidIsoDate(todayIso)) {
    throw new Error(`非法日期：${todayIso}`);
  }
  const year = Number(todayIso.slice(0, 4));
  const monthIndex = Number(todayIso.slice(5, 7)) - 1;
  const dueThisMonth = statementDateForMonth(year, monthIndex, repaymentDay);
  return dueThisMonth >= todayIso ? dueThisMonth : addMonthsClamped(dueThisMonth, 1);
}

export interface DueReminderAccountInput {
  id: string;
  name: string;
  templateType: 'credit' | 'funds' | 'investment' | 'stored' | 'debt' | 'lent';
  repaymentDay: number | null;
  reminderDaysBefore: number | null;
  isArchived: boolean;
}

export interface DueReminderHit {
  accountId: string;
  accountName: string;
  dueDate: string;
  kind: 'repayment' | 'collection';
}

/** 扫描当日命中提醒的账户（debt/lent/credit 且配置了还款/收款日与提前天数>0，未归档） */
export function collectDueRemindersForToday(
  accounts: readonly DueReminderAccountInput[],
  todayIso: string
): DueReminderHit[] {
  const hits: DueReminderHit[] = [];
  for (const acc of accounts) {
    if (acc.isArchived || acc.repaymentDay === null) {
      continue;
    }
    if (acc.templateType !== 'credit' && acc.templateType !== 'debt' && acc.templateType !== 'lent') {
      continue;
    }
    if (!acc.reminderDaysBefore || acc.reminderDaysBefore <= 0) {
      continue;
    }
    const remindDate = nextDueReminderDate({
      repaymentDay: acc.repaymentDay,
      reminderDaysBefore: acc.reminderDaysBefore,
      todayIso,
    });
    if (remindDate === todayIso) {
      hits.push({
        accountId: acc.id,
        accountName: acc.name,
        dueDate: nextDueDate(acc.repaymentDay, todayIso),
        kind: acc.templateType === 'lent' ? 'collection' : 'repayment',
      });
    }
  }
  return hits;
}

/** 聚合为单条通知文案（避免多账户 N 条通知轰炸），如「招行信用卡 还款日临近（12月10日）；张三借款 还款日临近（12月12日）」 */
export function formatDueReminderMessage(hits: readonly DueReminderHit[]): string {
  return hits
    .map((hit) => {
      const month = Number(hit.dueDate.slice(5, 7));
      const day = Number(hit.dueDate.slice(8, 10));
      const label = hit.kind === 'collection' ? '收款日临近' : '还款日临近';
      return `${hit.accountName} ${label}（${month}月${day}日）`;
    })
    .join('；');
}
