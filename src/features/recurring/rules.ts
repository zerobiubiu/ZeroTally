import { isValidIsoDate } from '../../shared/date/date';
import type { CurrencyCode } from '../../shared/currency/currency';
import { formatCentsToYuan } from '../../shared/money/money';
import { MAX_TRANSACTION_NOTE_LENGTH } from '../transactions/rules';
import type {
  CreditCardCycleDetails,
  RecurringFrequency,
  RecurringPlan,
  RecurringPostingWarning,
  SalaryAdjustmentInput,
} from './types';

export const RECURRING_PLANS_SETTING_KEY = 'recurring_plans_v1';
export const MAX_RECURRING_PLAN_NAME_LENGTH = 40;

/** 安全反序列化周期计划列表 */
export function parseRecurringPlans(raw: string | null): RecurringPlan[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is RecurringPlan =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as RecurringPlan).id === 'string' &&
        typeof (item as RecurringPlan).name === 'string' &&
        typeof (item as RecurringPlan).kind === 'string'
    );
  } catch {
    return [];
  }
}

/** 计算标准 ISO-8601 周键（YYYY-Wxx，周一为每周起点，归属由本周周四所在年份决定） */
function getIsoWeekKey(isoDate: string): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  const d = new Date(Date.UTC(year, month - 1, day));
  const weekday = d.getUTCDay() === 0 ? 7 : d.getUTCDay(); // 1..7（周一..周日）
  d.setUTCDate(d.getUTCDate() + 4 - weekday);
  const isoYear = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

/** 计算给定日期所在周期的唯一幂等键（用于防重入账） */
export function getPeriodKeyForDate(
  isoDate: string,
  frequency: RecurringFrequency
): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  if (frequency === 'yearly') {
    return `${year}`;
  }
  if (frequency === 'quarterly') {
    const quarter = Math.floor((month - 1) / 3) + 1;
    return `${year}-Q${quarter}`;
  }
  if (frequency === 'weekly') {
    return getIsoWeekKey(isoDate);
  }
  return isoDate.slice(0, 7);
}

/**
 * 推导季度/年度计划的触发月份锚点：
 * - yearly：1..12（缺省时取 createdAt 所在月份，否则回退 1）；
 * - quarterly：季内第 1..3 月（缺省时取 createdAt 在季度内的第几月，否则回退 1）；
 * - monthly / weekly：返回 null。
 */
export function resolvePlanMonthOfCycle(
  plan: Pick<RecurringPlan, 'frequency' | 'monthOfCycle' | 'createdAt'>
): number | null {
  if (plan.frequency === 'yearly') {
    if (typeof plan.monthOfCycle === 'number' && Number.isInteger(plan.monthOfCycle)) {
      return Math.max(1, Math.min(12, plan.monthOfCycle));
    }
    const createdDate = typeof plan.createdAt === 'string' ? plan.createdAt.slice(0, 10) : '';
    return isValidIsoDate(createdDate) ? Number(createdDate.slice(5, 7)) : 1;
  }
  if (plan.frequency === 'quarterly') {
    if (typeof plan.monthOfCycle === 'number' && Number.isInteger(plan.monthOfCycle)) {
      return Math.max(1, Math.min(3, plan.monthOfCycle));
    }
    const createdDate = typeof plan.createdAt === 'string' ? plan.createdAt.slice(0, 10) : '';
    if (isValidIsoDate(createdDate)) {
      const month = Number(createdDate.slice(5, 7));
      return ((month - 1) % 3) + 1;
    }
    return 1;
  }
  return null;
}

/** 判定周期计划在今天是否已到达应执行节点且当前周期尚未入账 */
export function isPlanDueForDate(plan: RecurringPlan, todayIso: string): boolean {
  if (!plan.enabled || !isValidIsoDate(todayIso)) {
    return false;
  }
  if (plan.kind === 'credit_card') {
    return false;
  }
  if (plan.kind === 'mortgage' && (plan.mortgage?.remainingPrincipalCents ?? 0) <= 0) {
    return false;
  }

  const currentPeriod = getPeriodKeyForDate(todayIso, plan.frequency);
  if (plan.lastPostedPeriod === currentPeriod) {
    return false;
  }

  if (plan.frequency === 'weekly') {
    const d = new Date(`${todayIso}T00:00:00Z`);
    const weekday = d.getUTCDay() === 0 ? 7 : d.getUTCDay(); // 1..7 (周一..周日)
    return weekday >= Math.max(1, Math.min(7, plan.dayOfCycle));
  }

  const monthOfYear = Number(todayIso.slice(5, 7));
  const dayOfMonth = Number(todayIso.slice(8, 10));
  const targetDay = Math.max(1, Math.min(28, plan.dayOfCycle));

  if (plan.frequency === 'yearly') {
    const targetMonth = resolvePlanMonthOfCycle(plan) ?? 1;
    if (monthOfYear !== targetMonth) {
      return monthOfYear > targetMonth;
    }
    return dayOfMonth >= targetDay;
  }

  if (plan.frequency === 'quarterly') {
    const targetMonthInQuarter = resolvePlanMonthOfCycle(plan) ?? 1;
    const monthInQuarter = ((monthOfYear - 1) % 3) + 1;
    if (monthInQuarter !== targetMonthInQuarter) {
      return monthInQuarter > targetMonthInQuarter;
    }
    return dayOfMonth >= targetDay;
  }

  return dayOfMonth >= targetDay;
}

/**
 * 入账前提醒判定（纯函数，数据库查询结果由调用方传入）：
 * - already_posted_period：同一周期已入账过（一个还款月内出现两次记录）；
 * - past_due：已超过约定还款日（可能产生滞纳金，或本月已通过其他方式还款）；
 * - same_month_expense：本月该账户已记录过同类支出（含创建计划前已还的情况）。
 */
export function evaluateRecurringPostingWarnings(params: {
  plan: Pick<RecurringPlan, 'kind' | 'frequency' | 'dayOfCycle' | 'lastPostedPeriod'>;
  todayIso: string;
  sameMonthExpenseCount: number;
}): RecurringPostingWarning[] {
  const { plan, todayIso } = params;
  if (plan.kind === 'credit_card' || !isValidIsoDate(todayIso)) {
    return [];
  }

  const warnings: RecurringPostingWarning[] = [];
  const currentPeriod = getPeriodKeyForDate(todayIso, plan.frequency);
  const postedThisPeriod = plan.lastPostedPeriod === currentPeriod;

  if (postedThisPeriod) {
    warnings.push({
      code: 'already_posted_period',
      message: '本周期已入账过一笔，继续记录会出现同月两次记录。',
    });
  }

  const dueDay = Math.max(1, Math.min(28, plan.dayOfCycle));
  const todayDay = Number(todayIso.slice(8, 10));
  if (plan.frequency !== 'weekly' && todayDay > dueDay) {
    warnings.push({
      code: 'past_due',
      message: `已超过每月 ${dueDay} 日的还款日 ${todayDay - dueDay} 天：若已通过其他方式还款请勿重复入账，逾期也可能产生滞纳金。`,
    });
  }

  if (!postedThisPeriod && params.sameMonthExpenseCount > 0) {
    warnings.push({
      code: 'same_month_expense',
      message: `本月该账户已有 ${params.sameMonthExpenseCount} 笔同类支出，可能已通过其他方式还款（含创建计划前本月已还的情况），请确认后再入账。`,
    });
  }

  return warnings;
}

/** 计算弹性月薪实发金额与带明细标注的备注文本（支持提前/延时日期及当月扣款/补贴） */
export function resolveSalaryPosting(params: {
  plan: Pick<RecurringPlan, 'name' | 'amountCents' | 'dayOfCycle' | 'note'>;
  adjustment: SalaryAdjustmentInput;
  currency?: CurrencyCode;
}): {
  netAmountCents: number;
  occurredOn: string;
  note: string;
  timingTag: 'on_time' | 'early' | 'delayed';
} {
  const { plan, adjustment } = params;
  const currency = params.currency ?? 'CNY';
  const deduction = Math.max(0, Math.trunc(adjustment.deductionCents));
  const bonus = Math.max(0, Math.trunc(adjustment.bonusCents));
  const netAmountCents = Math.max(0, plan.amountCents + bonus - deduction);
  if (netAmountCents <= 0) {
    throw new Error('扣款后实发金额须大于 0');
  }
  if (!isValidIsoDate(adjustment.occurredOn)) {
    throw new Error('到账日期格式无效');
  }

  const actualDay = Number(adjustment.occurredOn.slice(8, 10));
  const expectedDay = Math.max(1, Math.min(28, plan.dayOfCycle));
  const timingTag: 'on_time' | 'early' | 'delayed' =
    actualDay < expectedDay ? 'early' : actualDay > expectedDay ? 'delayed' : 'on_time';

  const parts: string[] = [plan.name];
  if (timingTag === 'early') {
    parts.push('提前发放');
  } else if (timingTag === 'delayed') {
    parts.push('延时发放');
  }
  if (bonus > 0) {
    parts.push(`加项 +${formatCentsToYuan(bonus, currency)}`);
  }
  if (deduction > 0) {
    parts.push(`扣款 -${formatCentsToYuan(deduction, currency)}`);
  }
  const extra = (adjustment.extraNote ?? plan.note ?? '').trim();
  if (extra) {
    parts.push(extra);
  }

  return {
    netAmountCents,
    occurredOn: adjustment.occurredOn,
    note: parts.join(' · ').slice(0, MAX_TRANSACTION_NOTE_LENGTH),
    timingTag,
  };
}

/** 计算信用卡距离下一个账单日与还款日的剩余天数 */
export function computeCreditCardCycleStatus(
  cycle: CreditCardCycleDetails,
  todayIso: string
): {
  daysUntilStatement: number;
  daysUntilDue: number;
  dueSoon: boolean;
} {
  const year = Number(todayIso.slice(0, 4));
  const month = Number(todayIso.slice(5, 7));
  const todayUtc = Date.UTC(year, month - 1, Number(todayIso.slice(8, 10)));

  const daysUntil = (targetDay: number): number => {
    const safeDay = Math.max(1, Math.min(28, Math.trunc(targetDay)));
    let candidate = Date.UTC(year, month - 1, safeDay);
    if (candidate < todayUtc) {
      candidate = Date.UTC(year, month, safeDay);
    }
    return Math.round((candidate - todayUtc) / 86_400_000);
  };

  const daysUntilStatement = daysUntil(cycle.statementDay);
  const daysUntilDue = daysUntil(cycle.dueDay);
  return {
    daysUntilStatement,
    daysUntilDue,
    dueSoon: daysUntilDue <= 5,
  };
}

/** 计算两个 ISO 日期之间相隔的非负天数（用于提前还款计息天数默认估算） */
export function diffIsoDays(fromIso: string, toIso: string): number {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) {
    return 0;
  }
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86_400_000));
}
