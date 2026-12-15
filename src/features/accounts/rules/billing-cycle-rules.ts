/**
 * 信用账户账期归属与展示纯规则（accounts 模块内，零 transactions 依赖）。
 *
 * 权威口径：
 * - 账期以「出账日」标识（YYYY-MM-DD）；
 * - 支持按账户独立配置出账日当天消费归属（StatementDayRule）：
 *   - `next`（默认）：出账日当天消费归入下一期，区间为 `[上一出账日, 本出账日前一天]`；
 *   - `current`：出账日当天消费归入本期，区间为 `[上一出账日次日, 本出账日]`；
 * - 两种口径统一以 `endDate < todayIso` 判定是否已出账（即包含今天的当前账期恒为未出账）；
 * - 短月钳制：出账日 29/30/31 在 2 月等短月按「当月最后一天」落地；
 * - 指定账期的还款先抵该期，其余还款按「最早账期优先」依次抵扣。
 */
import { isValidIsoDate, shiftIsoDate } from '../../../shared/date/date';
import type { StatementDayRule } from '../types';

export const DEFAULT_STATEMENT_DAY_RULE: StatementDayRule = 'next';

export interface BillingCycle {
  /** 本期出账日（YYYY-MM-DD，短月已钳制） */
  statementDate: string;
  /** 区间起（含） */
  startDate: string;
  /** 区间止（含） */
  endDate: string;
  /** 是否已出账（endDate < 今天；两种归属规则下当前期恒为未出账） */
  issued: boolean;
}

function pad2(value: number): string {
  return value.toString().padStart(2, '0');
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function assertStatementDay(statementDay: number): void {
  if (!Number.isInteger(statementDay) || statementDay < 1 || statementDay > 31) {
    throw new Error(`出账日须为 1-31 的整数：${statementDay}`);
  }
}

/** 指定年月的出账日（短月按当月最后一天钳制） */
export function statementDateForMonth(
  year: number,
  monthIndex: number,
  statementDay: number
): string {
  assertStatementDay(statementDay);
  const day = Math.min(statementDay, daysInMonth(year, monthIndex));
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

/** 日期加整月（日按目标月最后一天钳制，如 1-31 + 1 月 = 2-28/29） */
export function addMonthsClamped(isoDate: string, months: number): string {
  if (!isValidIsoDate(isoDate)) {
    throw new Error(`非法日期：${isoDate}`);
  }
  const [y, m, d] = isoDate.split('-').map(Number);
  const total = (y! * 12 + (m! - 1)) + months;
  const year = Math.floor(total / 12);
  const monthIndex = total % 12;
  const day = Math.min(d!, daysInMonth(year, monthIndex));
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

/** 从「出账日锚点 + 月偏移」直接计算目标月出账日（短月钳制不跨月传递，避免 2 月钳制日污染后续月份） */
function statementDateAtOffset(
  year: number,
  monthIndex: number,
  statementDay: number,
  offsetMonths: number
): string {
  const total = year * 12 + monthIndex + offsetMonths;
  return statementDateForMonth(Math.floor(total / 12), total % 12, statementDay);
}

/**
 * 消费日期归属账期的出账日：
 * - `rule === 'next'`（默认）：出账日当天（含短月钳制日）消费归下一期；
 * - `rule === 'current'`：出账日当天消费归本期，次日起归下一期。
 */
export function billingStatementDateForOccurrence(
  statementDay: number,
  occurredOn: string,
  rule: StatementDayRule = DEFAULT_STATEMENT_DAY_RULE
): string {
  assertStatementDay(statementDay);
  if (!isValidIsoDate(occurredOn)) {
    throw new Error(`非法消费日期：${occurredOn}`);
  }
  const year = Number(occurredOn.slice(0, 4));
  const monthIndex = Number(occurredOn.slice(5, 7)) - 1;
  const current = statementDateForMonth(year, monthIndex, statementDay);
  const belongsToNext = rule === 'current' ? occurredOn > current : occurredOn >= current;
  return belongsToNext ? statementDateAtOffset(year, monthIndex, statementDay, 1) : current;
}

/**
 * 以出账日为锚构建账期区间：
 * - `rule === 'next'`：`[上一出账日, 本出账日前一天]`
 * - `rule === 'current'`：`[上一出账日次日, 本出账日]`
 */
export function billingCycleForStatementDate(
  statementDay: number,
  statementDate: string,
  todayIso: string,
  rule: StatementDayRule = DEFAULT_STATEMENT_DAY_RULE
): BillingCycle {
  assertStatementDay(statementDay);
  if (!isValidIsoDate(statementDate) || !isValidIsoDate(todayIso)) {
    throw new Error('账期日期格式无效');
  }
  const year = Number(statementDate.slice(0, 4));
  const monthIndex = Number(statementDate.slice(5, 7)) - 1;
  const prev = statementDateAtOffset(year, monthIndex, statementDay, -1);
  const startDate = rule === 'current' ? shiftIsoDate(prev, 1) : prev;
  const endDate = rule === 'current' ? statementDate : shiftIsoDate(statementDate, -1);
  return {
    statementDate,
    startDate,
    endDate,
    issued: endDate < todayIso,
  };
}

/** 账期前后切换：按原始出账日重新落地，避免 29-31 号出账日被短月钳制后错位 */
export function shiftStatementDate(
  statementDay: number,
  statementDate: string,
  deltaMonths: number
): string {
  if (!isValidIsoDate(statementDate)) {
    throw new Error('账期日期格式无效');
  }
  return statementDateAtOffset(
    Number(statementDate.slice(0, 4)),
    Number(statementDate.slice(5, 7)) - 1,
    statementDay,
    deltaMonths
  );
}

/**
 * 枚举截至 today 的全部账期（最早消费所属期 → 当前未出账期），供还款抵扣计算。
 * earliestOccurredOn 为 null（无任何消费）时仅返回当前未出账期。
 */
export function enumerateBillingCycles(
  statementDay: number,
  todayIso: string,
  earliestOccurredOn: string | null,
  rule: StatementDayRule = DEFAULT_STATEMENT_DAY_RULE
): BillingCycle[] {
  const current = billingCycleForStatementDate(
    statementDay,
    billingStatementDateForOccurrence(statementDay, todayIso, rule),
    todayIso,
    rule
  );
  if (!earliestOccurredOn) {
    return [current];
  }
  const firstStatement = billingStatementDateForOccurrence(statementDay, earliestOccurredOn, rule);
  // 若最早消费落在未来日期（晚于当前未出账期），截至 today 仅存在当前未出账期，避免无限向未来枚举
  if (firstStatement >= current.statementDate) {
    return [current];
  }
  const firstYear = Number(firstStatement.slice(0, 4));
  const firstMonthIndex = Number(firstStatement.slice(5, 7)) - 1;
  const cycles: BillingCycle[] = [];
  for (let i = 0; i < 1200; i += 1) {
    const cursor = statementDateAtOffset(firstYear, firstMonthIndex, statementDay, i);
    const cycle = billingCycleForStatementDate(statementDay, cursor, todayIso, rule);
    cycles.push(cycle);
    if (cursor >= current.statementDate) {
      break;
    }
  }
  return cycles;
}

/** 账期中文标签：「11月20日出账」；已出账 / 未出账由调用方按 issued 拼接 */
export function formatBillingCycleLabel(cycle: BillingCycle): string {
  const month = Number(cycle.statementDate.slice(5, 7));
  const day = Number(cycle.statementDate.slice(8, 10));
  return `${month}月${day}日出账`;
}

/** 出账日当天消费归属规则可读文案 */
export function formatStatementDayRuleLabel(rule: StatementDayRule): string {
  return rule === 'current' ? '出账日当天消费计入本期' : '出账日当天消费计入下一期';
}

/**
 * 推导指定账期对应的还款日（YYYY-MM-DD）：
 * 若还款日 > 原始出账日则落在出账日同月，否则落在出账日次月（均按短月钳制）。
 * 传入 `statementDay` 时按原始出账日比较，避免短月（2 月/小月）钳制后的日期把次月还款日误判到当月。
 */
export function dueDateForBillingCycle(
  statementDate: string,
  repaymentDay: number | null,
  statementDay?: number | null
): string | null {
  if (repaymentDay === null || !isValidIsoDate(statementDate)) {
    return null;
  }
  const year = Number(statementDate.slice(0, 4));
  const monthIndex = Number(statementDate.slice(5, 7)) - 1;
  const anchorStatementDay =
    typeof statementDay === 'number' &&
    Number.isInteger(statementDay) &&
    statementDay >= 1 &&
    statementDay <= 31
      ? statementDay
      : Number(statementDate.slice(8, 10));
  const targetOffset = repaymentDay > anchorStatementDay ? 0 : 1;
  return statementDateAtOffset(year, monthIndex, repaymentDay, targetOffset);
}

export interface CycleNetInput {
  statementDate: string;
  /** 期内消费净额（分，支出 − 退款，可为负） */
  netCents: number;
}

export interface CycleRemaining {
  statementDate: string;
  netCents: number;
  /** 抵扣后剩余待还（分，>= 0） */
  remainingCents: number;
}

/**
 * 还款抵扣规则：
 * 1. 指定账期的还款（repaidByCycle）先抵该期，不超过该期净额；
 * 2. 其余已还额度 = 各期净额之和 − 已指定抵扣 − 当前总欠款，按最早账期优先依次抵扣。
 * 以当前总欠款为锚，因此转账还款、平账等未指定账期的变动自然计入；净额为负的账期不占额度。
 */
export function allocateRepaymentToCycles(
  cycles: readonly CycleNetInput[],
  totalDebtCents: number,
  repaidByCycle: Readonly<Record<string, number>> = {}
): CycleRemaining[] {
  const result = [...cycles]
    .sort((a, b) => a.statementDate.localeCompare(b.statementDate))
    .map((cycle) => {
      const owed = Math.max(0, cycle.netCents);
      const tagged = Math.min(owed, Math.max(0, repaidByCycle[cycle.statementDate] ?? 0));
      return {
        statementDate: cycle.statementDate,
        netCents: cycle.netCents,
        remainingCents: owed - tagged,
      };
    });
  let pool =
    result.reduce((sum, cycle) => sum + cycle.remainingCents, 0) - Math.max(0, totalDebtCents);
  for (const cycle of result) {
    if (pool <= 0) {
      break;
    }
    const used = Math.min(pool, cycle.remainingCents);
    cycle.remainingCents -= used;
    pool -= used;
  }
  return result;
}
