/**
 * 欠款 / 借出按日单利与投资理财固定存款计息纯规则（单位：分，年利率以基点整数表示，1bp=0.01%）。
 *
 * 口径：
 * - debt / lent：按日单利，实际天数 / 365；计息区间 [起息日, 截止日] 双端含当日；
 *   起息日前应计为 0；无息（0 或缺省）为 0；不做复利、不自动计提；
 *   利息入账走平账通道，入账后起息日顺延到次日，避免重复计息。
 * - investment 固定存款：到期日 = 起存日 + 存期月（月末钳制）；
 *   到期利息 = 本金 × 年利率 × 存期 / 12，一次性整期计息（不按日计提）；到期入账后起存日顺延到到期日（同条件续存）。
 * - 舍入：统一四舍五入到分（Math.round）。
 */
import { isValidIsoDate } from '../../../shared/date/date';
import { addMonthsClamped } from './billing-cycle-rules';

const MS_PER_DAY = 86_400_000;

function isoToUtcMs(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

/** 双端含当日的实际天数（end < start 时为 0） */
export function countAccrualDays(startIso: string, endIso: string): number {
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso)) {
    return 0;
  }
  const diff = Math.floor((isoToUtcMs(endIso) - isoToUtcMs(startIso)) / MS_PER_DAY) + 1;
  return Math.max(0, diff);
}

/** 计息所需的账户余额变动（按发生日期，分） */
export interface BalanceFlow {
  occurredOn: string;
  deltaCents: number;
}

/**
 * 按日单利应计利息（分）：按每日日终本金分段计息，部分还款 / 追加借款只影响变动当日及之后。
 * 日终余额由当前余额逆推流水得到；平账不产生流水，视为一直存在。
 * 无息 / 缺起息日 / 截止日早于起息日 → 0；整体四舍五入到分，避免逐日舍入误差。
 */
export function computeDailySimpleInterestCents(params: {
  /** 当前余额（欠款为负、借出为正） */
  balanceCents: number;
  kind: 'debt' | 'lent';
  flows: readonly BalanceFlow[];
  interestRateBp: number | null;
  interestStartDate: string | null;
  asOfIso: string;
}): number {
  const { balanceCents, kind, flows, interestRateBp, interestStartDate, asOfIso } = params;
  if (!interestRateBp || interestRateBp <= 0 || !interestStartDate) {
    return 0;
  }
  if (countAccrualDays(interestStartDate, asOfIso) <= 0) {
    return 0;
  }
  const sign = kind === 'debt' ? -1 : 1;
  // 分段点：起息日 + 计息区间内的每个变动日
  const points = [
    ...new Set([
      interestStartDate,
      ...flows
        .map((flow) => flow.occurredOn)
        .filter((date) => date > interestStartDate && date <= asOfIso),
    ]),
  ].sort();
  let principalDays = 0n;
  points.forEach((start, idx) => {
    const next = points[idx + 1];
    const days = next
      ? countAccrualDays(start, next) - 1
      : countAccrualDays(start, asOfIso);
    const laterDelta = flows
      .filter((flow) => flow.occurredOn > start)
      .reduce((sum, flow) => sum + flow.deltaCents, 0);
    const dayPrincipal = Math.max(0, sign * (balanceCents - laterDelta));
    principalDays += BigInt(dayPrincipal) * BigInt(days);
  });
  const denom = 10_000n * 365n;
  const numerator = principalDays * BigInt(interestRateBp);
  return Number((numerator + denom / 2n) / denom);
}

/** 固定存款三要素齐备（存期 + 年利率 + 起存日）即视为固定存款账户 */
export function isFixedDeposit(params: {
  depositTermMonths: number | null;
  depositStartDate: string | null;
  interestRateBp: number | null;
}): boolean {
  return (
    params.depositTermMonths !== null &&
    params.depositTermMonths > 0 &&
    params.depositStartDate !== null &&
    isValidIsoDate(params.depositStartDate) &&
    params.interestRateBp !== null
  );
}

/** 固定存款到期日 = 起存日 + 存期月（月末钳制，如 1-31 起存 1 个月 → 2-28/29） */
export function depositMaturityDate(depositStartDate: string, depositTermMonths: number): string {
  if (!isValidIsoDate(depositStartDate)) {
    throw new Error(`非法起存日：${depositStartDate}`);
  }
  if (!Number.isInteger(depositTermMonths) || depositTermMonths < 1) {
    throw new Error(`存期须为正整数月：${depositTermMonths}`);
  }
  return addMonthsClamped(depositStartDate, depositTermMonths);
}

/**
 * 固定存款到期利息（分）：本金 × 年利率(bp)/10000 × 存期/12，一次性整期计息，四舍五入到分。
 * 无息为 0；未到期与已到期同口径（不按日计提）。
 */
export function computeDepositInterestCents(params: {
  principalCents: number;
  interestRateBp: number | null;
  depositTermMonths: number | null;
}): number {
  const { principalCents, interestRateBp, depositTermMonths } = params;
  if (!interestRateBp || interestRateBp <= 0 || !depositTermMonths || depositTermMonths <= 0) {
    return 0;
  }
  const principal = Math.max(0, principalCents);
  if (principal <= 0) {
    return 0;
  }
  const denom = 10_000n * 12n;
  const numerator = BigInt(principal) * BigInt(interestRateBp) * BigInt(depositTermMonths);
  return Number((numerator + denom / 2n) / denom);
}

/** 年利率基点 → 年化百分比展示文本（如 350 → 「3.50%」） */
export function formatAnnualRatePercent(interestRateBp: number): string {
  return `${(interestRateBp / 100).toFixed(2)}%`;
}
