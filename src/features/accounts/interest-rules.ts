/**
 * 欠款 / 借出按日单利与投资理财固定存款计息纯规则（单位：分，年利率以基点整数表示，1bp=0.01%）。
 *
 * 口径：
 * - debt / lent：按日单利，实际天数 / 365；计息区间 [起息日, 截止日] 双端含当日；
 *   起息日前应计为 0；无息（0 或缺省）为 0；不做复利、不自动计提，入账走平账通道。
 * - investment 固定存款：到期日 = 起存日 + 存期月（月末钳制）；
 *   到期利息 = 本金 × 年利率 × 存期 / 12，一次性整期计息（不按日计提），未到期同样按整期展示。
 * - 舍入：统一四舍五入到分（Math.round）。
 */
import { isValidIsoDate } from '../../shared/date/date';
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

/**
 * 按日单利应计利息（分）：本金 × 年利率(bp)/10000 × 实际天数/365，四舍五入到分。
 * 无息 / 缺起息日 / 截止日早于起息日 → 0。
 */
export function computeDailySimpleInterestCents(params: {
  principalCents: number;
  interestRateBp: number | null;
  interestStartDate: string | null;
  asOfIso: string;
}): number {
  const { principalCents, interestRateBp, interestStartDate, asOfIso } = params;
  if (!interestRateBp || interestRateBp <= 0 || !interestStartDate) {
    return 0;
  }
  const principal = Math.abs(principalCents);
  if (principal <= 0) {
    return 0;
  }
  const days = countAccrualDays(interestStartDate, asOfIso);
  if (days <= 0) {
    return 0;
  }
  return Math.round((principal * interestRateBp * days) / (10_000 * 365));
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
  const principal = Math.abs(principalCents);
  if (principal <= 0) {
    return 0;
  }
  return Math.round((principal * interestRateBp * depositTermMonths) / (10_000 * 12));
}

/** 年利率基点 → 年化百分比展示文本（如 350 → 「3.50%」） */
export function formatAnnualRatePercent(interestRateBp: number): string {
  return `${(interestRateBp / 100).toFixed(2)}%`;
}
