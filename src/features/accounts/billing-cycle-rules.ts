/**
 * 信用账户账期归属与展示纯规则（accounts 模块内，零 transactions 依赖）。
 *
 * 权威口径：
 * - 账期以「出账日」标识（YYYY-MM-DD），区间为 (上一出账日, 本出账日]；
 * - **出账日当天的消费归入下一期**（即当天开启新账期，计入下一次出账的账单）；
 * - 短月钳制：出账日 29/30/31 在 2 月等短月按「当月最后一天」落地；
 * - 账期仅为展示口径：还款不改变账期归属，还款后各期显示金额按「最早账期优先」就近抵扣。
 */
import { isValidIsoDate, shiftIsoDate } from '../../shared/date/date';

export interface BillingCycle {
  /** 本期出账日（YYYY-MM-DD，短月已钳制） */
  statementDate: string;
  /** 区间起（含）：上一出账日次日 */
  startDate: string;
  /** 区间止（含）：本期出账日 */
  endDate: string;
  /** 是否已出账（出账日 <= 今天） */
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
 * 出账日当天（含短月钳制日）消费归下一期，其余归当月出账期。
 */
export function billingStatementDateForOccurrence(
  statementDay: number,
  occurredOn: string
): string {
  assertStatementDay(statementDay);
  if (!isValidIsoDate(occurredOn)) {
    throw new Error(`非法消费日期：${occurredOn}`);
  }
  const year = Number(occurredOn.slice(0, 4));
  const monthIndex = Number(occurredOn.slice(5, 7)) - 1;
  const current = statementDateForMonth(year, monthIndex, statementDay);
  return occurredOn >= current
    ? statementDateAtOffset(year, monthIndex, statementDay, 1)
    : current;
}

/** 以出账日为锚构建账期区间 (上一出账日, 本出账日]（上一出账日按原始出账日重新钳制） */
export function billingCycleForStatementDate(
  statementDay: number,
  statementDate: string,
  todayIso: string
): BillingCycle {
  assertStatementDay(statementDay);
  if (!isValidIsoDate(statementDate) || !isValidIsoDate(todayIso)) {
    throw new Error('账期日期格式无效');
  }
  const year = Number(statementDate.slice(0, 4));
  const monthIndex = Number(statementDate.slice(5, 7)) - 1;
  const prev = statementDateAtOffset(year, monthIndex, statementDay, -1);
  return {
    statementDate,
    startDate: shiftIsoDate(prev, 1),
    endDate: statementDate,
    issued: statementDate <= todayIso,
  };
}

/**
 * 枚举截至 today 的全部账期（最早消费所属期 → 当前未出账期），供还款就近抵扣展示。
 * earliestOccurredOn 为 null（无任何消费）时仅返回当前未出账期。
 */
export function enumerateBillingCycles(
  statementDay: number,
  todayIso: string,
  earliestOccurredOn: string | null
): BillingCycle[] {
  const current = billingCycleForStatementDate(
    statementDay,
    billingStatementDateForOccurrence(statementDay, todayIso),
    todayIso
  );
  if (!earliestOccurredOn) {
    return [current];
  }
  const firstStatement = billingStatementDateForOccurrence(statementDay, earliestOccurredOn);
  const firstYear = Number(firstStatement.slice(0, 4));
  const firstMonthIndex = Number(firstStatement.slice(5, 7)) - 1;
  const cycles: BillingCycle[] = [];
  // 消费日期不可能晚于今天，循环必然在 current 处终止；上限兜底防御脏数据
  for (let i = 0; i < 1200; i += 1) {
    const cursor = statementDateAtOffset(firstYear, firstMonthIndex, statementDay, i);
    const cycle = billingCycleForStatementDate(statementDay, cursor, todayIso);
    cycles.push(cycle);
    if (cursor === current.statementDate) {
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

export interface CycleNetInput {
  statementDate: string;
  /** 期内消费净额（分，支出 − 退款，可为负） */
  netCents: number;
}

export interface CycleRemaining {
  statementDate: string;
  netCents: number;
  /** 就近抵扣后剩余待还（分，>= 0） */
  remainingCents: number;
}

/**
 * 还款就近抵扣展示规则（纯展示，不落库、不改账期归属）：
 * 以当前总欠款（负余额取绝对值）为额度，按出账日升序（最早账期优先）逐期冲抵各期消费净额；
 * 剩余额度不足以覆盖某期净额时，该期显示部分剩余，其后各期剩余为 0；
 * 净额为负的账期不占用额度；无欠款时各期剩余一律为 0。
 */
export function allocateRepaymentToCycles(
  cycles: readonly CycleNetInput[],
  totalDebtCents: number
): CycleRemaining[] {
  const sorted = [...cycles].sort((a, b) => a.statementDate.localeCompare(b.statementDate));
  let remainingDebt = Math.max(0, totalDebtCents);
  return sorted.map((cycle) => {
    const net = Math.max(0, cycle.netCents);
    const remaining = Math.min(net, remainingDebt);
    remainingDebt -= remaining;
    return {
      statementDate: cycle.statementDate,
      netCents: cycle.netCents,
      remainingCents: remaining,
    };
  });
}
