import type {
  MortgageDetails,
  MortgageInstallmentPreview,
  MortgagePrepaymentMode,
  MortgagePrepaymentSimulation,
  MortgageRateAdjustment,
  MortgageRepaymentMethod,
  MortgageScheduleItem,
} from './types';

export const MAX_MORTGAGE_RATE_BP = 10_000;
export const MAX_MORTGAGE_RATE_ADJUSTMENTS = 24;
export const MAX_MORTGAGE_PLAN_HISTORY = 12;
const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 宽松规范化已持久化的利率调整：过滤损坏项、按生效月去重并升序排列。 */
export function normalizeMortgageRateAdjustments(
  raw: unknown
): MortgageRateAdjustment[] {
  if (!Array.isArray(raw)) return [];
  const byMonth = new Map<string, MortgageRateAdjustment>();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const effectiveFrom = typeof obj.effectiveFrom === 'string' ? obj.effectiveFrom.trim() : '';
    const rate = obj.annualRateBps;
    if (
      !MONTH_KEY_PATTERN.test(effectiveFrom) ||
      typeof rate !== 'number' ||
      !Number.isInteger(rate) ||
      rate < 0 ||
      rate > MAX_MORTGAGE_RATE_BP
    ) {
      continue;
    }
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 80)
        : `rate_${effectiveFrom}`;
    const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 40) : '';
    byMonth.set(effectiveFrom, { id, effectiveFrom, annualRateBps: rate, note });
  }
  return Array.from(byMonth.values())
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
    .slice(-MAX_MORTGAGE_RATE_ADJUSTMENTS);
}

/** 严格校验待保存的利率调整：发现非法参数、重复月份或超量时抛出中文错误。 */
export function validateMortgageRateAdjustmentsForSave(
  raw: readonly MortgageRateAdjustment[]
): MortgageRateAdjustment[] {
  if (raw.length > MAX_MORTGAGE_RATE_ADJUSTMENTS) {
    throw new Error(`最多可设置 ${MAX_MORTGAGE_RATE_ADJUSTMENTS} 条利率调整`);
  }
  const seenMonths = new Set<string>();
  const seenIds = new Set<string>();
  const normalized: MortgageRateAdjustment[] = [];
  for (const item of raw) {
    const effectiveFrom = item.effectiveFrom.trim();
    if (!MONTH_KEY_PATTERN.test(effectiveFrom)) {
      throw new Error('利率调整生效月份格式应为 YYYY-MM（如 2027-01）');
    }
    if (seenMonths.has(effectiveFrom)) {
      throw new Error(`生效月份 ${effectiveFrom} 存在重复的利率调整`);
    }
    seenMonths.add(effectiveFrom);
    const id = item.id.trim();
    if (!id || id.length > 80 || seenIds.has(id)) {
      throw new Error('利率调整标识无效或重复');
    }
    seenIds.add(id);
    if (
      !Number.isInteger(item.annualRateBps) ||
      item.annualRateBps < 0 ||
      item.annualRateBps > MAX_MORTGAGE_RATE_BP
    ) {
      throw new Error('年利率须在 0% ~ 100% 之间');
    }
    const note = item.note.trim();
    if (note.length > 40) {
      throw new Error('利率调整备注不能超过 40 个字符');
    }
    normalized.push({ id, effectiveFrom, annualRateBps: item.annualRateBps, note });
  }
  return normalized.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}

/** 计算指定自然月的执行年利率：取生效月不晚于该月的最后一条调整，否则用基础利率。 */
export function resolveMortgageAnnualRateBps(
  baseAnnualRateBps: number,
  adjustments: readonly MortgageRateAdjustment[] | undefined,
  monthKey: string
): number {
  let rate = Math.max(0, Math.trunc(baseAnnualRateBps));
  if (!adjustments || adjustments.length === 0) return rate;
  for (const item of adjustments) {
    if (item.effectiveFrom <= monthKey && item.annualRateBps >= 0) {
      rate = item.annualRateBps;
    }
  }
  return rate;
}

/** 汇总还款计划：下期月供、累计还款、累计利息与最后一期日期。 */
export function summarizeMortgageSchedule(schedule: readonly MortgageScheduleItem[]): {
  nextPaymentCents: number;
  totalPaymentCents: number;
  totalInterestCents: number;
  lastDueOn: string | null;
} {
  let totalPaymentCents = 0;
  let totalInterestCents = 0;
  for (const item of schedule) {
    totalPaymentCents += item.paymentCents;
    totalInterestCents += item.interestCents;
  }
  return {
    nextPaymentCents: schedule.length > 0 ? schedule[0]!.paymentCents : 0,
    totalPaymentCents,
    totalInterestCents,
    lastDueOn: schedule.length > 0 ? schedule[schedule.length - 1]!.dueOn : null,
  };
}

/**
 * 将年利率（万分比 bps，如 3.45% = 345）转换为月利率小数。
 */
export function annualBpsToMonthlyRate(annualRateBps: number): number {
  return Math.max(0, annualRateBps) / 10_000 / 12;
}

/**
 * 计算下一期月供拆解（严格以整数「分」输出）：
 * - equal_installment（等额本息）：月供 = P * r * (1+r)^n / ((1+r)^n - 1)
 * - equal_principal（等额本金）：当期本金 = round(P / n)，当期利息 = round(P * r)
 */
export function computeNextMortgageInstallment(params: {
  method: MortgageRepaymentMethod;
  remainingPrincipalCents: number;
  annualRateBps: number;
  remainingMonths: number;
}): MortgageInstallmentPreview {
  const P = Math.max(0, Math.trunc(params.remainingPrincipalCents));
  const n = Math.max(0, Math.trunc(params.remainingMonths));
  if (P === 0 || n === 0) {
    return {
      paymentCents: 0,
      principalCents: 0,
      interestCents: 0,
      remainingPrincipalAfterCents: 0,
    };
  }

  const r = annualBpsToMonthlyRate(params.annualRateBps);
  const interestCents = Math.round(P * r);

  if (n === 1) {
    return {
      paymentCents: P + interestCents,
      principalCents: P,
      interestCents,
      remainingPrincipalAfterCents: 0,
    };
  }

  if (params.method === 'equal_principal') {
    const principalCents = Math.min(P, Math.round(P / n));
    return {
      paymentCents: principalCents + interestCents,
      principalCents,
      interestCents,
      remainingPrincipalAfterCents: Math.max(0, P - principalCents),
    };
  }

  // 等额本息
  if (r === 0) {
    const principalCents = Math.min(P, Math.round(P / n));
    return {
      paymentCents: principalCents,
      principalCents,
      interestCents: 0,
      remainingPrincipalAfterCents: Math.max(0, P - principalCents),
    };
  }

  const factor = Math.pow(1 + r, n);
  const paymentCents = Math.round((P * r * factor) / (factor - 1));
  const principalCents = Math.min(P, Math.max(0, paymentCents - interestCents));
  return {
    paymentCents: principalCents + interestCents,
    principalCents,
    interestCents,
    remainingPrincipalAfterCents: Math.max(0, P - principalCents),
  };
}

/**
 * 计算「每月固定还款日」在给定基准日之后的下一个应还日期（严格晚于基准日）：
 * - 基准日早于当月还款日 → 当月还款日；
 * - 否则顺延至下月还款日（还款日按 1~28 收敛，避免月末缺日）。
 */
export function nextMonthlyDueDate(fromIso: string, dayOfCycle: number): string {
  const safeDay = Math.max(1, Math.min(28, Math.trunc(dayOfCycle)));
  const year = Number(fromIso.slice(0, 4));
  const month = Number(fromIso.slice(5, 7));
  const day = Number(fromIso.slice(8, 10));
  const pad = (value: number) => String(value).padStart(2, '0');
  const thisMonth = `${year}-${pad(month)}-${pad(safeDay)}`;
  if (day < safeDay) {
    return thisMonth;
  }
  const next = new Date(Date.UTC(year, month, safeDay));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(safeDay)}`;
}

/**
 * 还款计划的计息基准日：
 * - 有上次还款日：直接从该日起算（首期严格晚于它）；
 * - 无上次还款日：取「上个月的还款日」为锚点，使本月尚未入账的一期（无论已到日或未到日）
 *   成为首期，既不漏掉逾期月份，也不把上月已还的旧期算进来。
 */
export function resolveMortgageScheduleStartIso(params: {
  lastPaymentDate?: string;
  todayIso: string;
  dayOfCycle: number;
}): string {
  if (params.lastPaymentDate) {
    return params.lastPaymentDate;
  }
  const safeDay = Math.max(1, Math.min(28, Math.trunc(params.dayOfCycle)));
  const year = Number(params.todayIso.slice(0, 4));
  const month = Number(params.todayIso.slice(5, 7));
  const previousMonth = new Date(Date.UTC(year, month - 2, safeDay));
  const previousMonthText = String(previousMonth.getUTCMonth() + 1).padStart(2, '0');
  return `${previousMonth.getUTCFullYear()}-${previousMonthText}-${String(safeDay).padStart(2, '0')}`;
}

/**
 * 生成自当前状态起的完整房贷还款计划（逐期本息拆解与剩余本金）。
 * 用于「还款计划」查看页与提前还款前的整体预估，最多输出 600 期。
 */
export function buildMortgageSchedule(params: {
  method: MortgageRepaymentMethod;
  remainingPrincipalCents: number;
  annualRateBps: number;
  remainingMonths: number;
  dayOfCycle: number;
  /** 计息基准日（通常为上次还款日或今天），首期严格晚于该日 */
  startFromIso: string;
  /** 可选分段利率调整：按期次到期月份解析执行年利率 */
  rateAdjustments?: readonly MortgageRateAdjustment[];
}): MortgageScheduleItem[] {
  const total = Math.max(0, Math.min(600, Math.trunc(params.remainingMonths)));
  const items: MortgageScheduleItem[] = [];
  let remainingPrincipalCents = Math.max(0, Math.trunc(params.remainingPrincipalCents));
  let remainingMonths = total;
  let dueOn = nextMonthlyDueDate(params.startFromIso, params.dayOfCycle);
  const adjustments = normalizeMortgageRateAdjustments(params.rateAdjustments);

  for (let index = 1; index <= total; index += 1) {
    const preview = computeNextMortgageInstallment({
      method: params.method,
      remainingPrincipalCents,
      annualRateBps: resolveMortgageAnnualRateBps(
        params.annualRateBps,
        adjustments,
        dueOn.slice(0, 7)
      ),
      remainingMonths,
    });
    items.push({
      period: index,
      dueOn,
      paymentCents: preview.paymentCents,
      principalCents: preview.principalCents,
      interestCents: preview.interestCents,
      remainingPrincipalCents: preview.remainingPrincipalAfterCents,
    });
    remainingPrincipalCents = preview.remainingPrincipalAfterCents;
    remainingMonths -= 1;
    dueOn = nextMonthlyDueDate(dueOn, params.dayOfCycle);
  }

  return items;
}

/**
 * 估算剩余全部期数的总利息支出（分），用于计算提前还款节省的总利息。
 */
export function computeTotalRemainingInterestCents(params: {
  method: MortgageRepaymentMethod;
  remainingPrincipalCents: number;
  annualRateBps: number;
  remainingMonths: number;
}): number {
  let remP = Math.max(0, Math.trunc(params.remainingPrincipalCents));
  let remN = Math.max(0, Math.trunc(params.remainingMonths));
  let totalInterest = 0;

  while (remP > 0 && remN > 0) {
    const next = computeNextMortgageInstallment({
      method: params.method,
      remainingPrincipalCents: remP,
      annualRateBps: params.annualRateBps,
      remainingMonths: remN,
    });
    totalInterest += next.interestCents;
    remP = next.remainingPrincipalAfterCents;
    remN -= 1;
  }
  return totalInterest;
}

/**
 * 反解等额本息在「缩短期限（保持原月供相近）」模式下的新剩余期数（月）。
 */
function solveShortenedMonths(params: {
  newPrincipalCents: number;
  annualRateBps: number;
  targetPaymentCents: number;
  oldRemainingMonths: number;
}): number {
  const P = params.newPrincipalCents;
  const r = annualBpsToMonthlyRate(params.annualRateBps);
  const M = Math.max(1, params.targetPaymentCents);

  if (P <= 0) {
    return 0;
  }

  if (r === 0) {
    return Math.max(1, Math.min(params.oldRemainingMonths, Math.ceil(P / M)));
  }

  // 等额本息反解期数：n = ceil(-ln(1 - P*r/M) / ln(1 + r))
  const ratio = (P * r) / M;
  if (ratio >= 0.999) {
    return Math.max(1, params.oldRemainingMonths);
  }
  const n = Math.ceil(-Math.log(1 - ratio) / Math.log(1 + r));
  return Math.max(1, Math.min(params.oldRemainingMonths, n));
}

/**
 * 房贷提前还款精确试算引擎：
 * - 支持「减少月供（期限不变）」与「缩短期限（月供近似不变）」两种银行主流模式；
 * - 按银行通行实际占用天数（年利率 / 360 × 天数）计算提前还款当日应结清利息；
 * - 精准给出提前还款后首月（次月）月供总额、本金、利息以及累计节省利息。
 */
export function simulateMortgagePrepayment(params: {
  mortgage: MortgageDetails;
  prepayPrincipalCents: number;
  /** 距离上次还款日的计息天数（0~31，银行常见按天计息） */
  interestDays: number;
  mode: MortgagePrepaymentMode;
}): MortgagePrepaymentSimulation {
  const { mortgage, mode } = params;
  const currentP = Math.max(0, Math.trunc(mortgage.remainingPrincipalCents));
  const currentN = Math.max(0, Math.trunc(mortgage.remainingMonths));
  const prepayP = Math.min(currentP, Math.max(0, Math.trunc(params.prepayPrincipalCents)));
  const interestDays = Math.max(0, Math.min(365, Math.trunc(params.interestDays)));

  const beforeNext = computeNextMortgageInstallment({
    method: mortgage.method,
    remainingPrincipalCents: currentP,
    annualRateBps: mortgage.annualRateBps,
    remainingMonths: currentN,
  });

  const beforeTotalInterest = computeTotalRemainingInterestCents({
    method: mortgage.method,
    remainingPrincipalCents: currentP,
    annualRateBps: mortgage.annualRateBps,
    remainingMonths: currentN,
  });

  // 银行通行日利率 = 年利率 / 360，按实际占用天数计息（针对全部未还本金或提前还本部分，这里采用国内主流按提前归还本金占用天数结息）
  const dailyRate = Math.max(0, mortgage.annualRateBps) / 10_000 / 360;
  const accruedInterestCents = Math.round(prepayP * dailyRate * interestDays);
  const newRemainingPrincipalCents = Math.max(0, currentP - prepayP);
  const paidOff = newRemainingPrincipalCents === 0;

  let newRemainingMonths = paidOff ? 0 : currentN;
  if (!paidOff && mode === 'shorten_term') {
    if (mortgage.method === 'equal_principal') {
      const oldPrincipalPerMonth = Math.max(1, Math.round(currentP / Math.max(1, currentN)));
      newRemainingMonths = Math.max(1, Math.min(currentN, Math.ceil(newRemainingPrincipalCents / oldPrincipalPerMonth)));
    } else {
      newRemainingMonths = solveShortenedMonths({
        newPrincipalCents: newRemainingPrincipalCents,
        annualRateBps: mortgage.annualRateBps,
        targetPaymentCents: beforeNext.paymentCents,
        oldRemainingMonths: currentN,
      });
    }
  }

  const afterNext = paidOff
    ? {
        paymentCents: 0,
        principalCents: 0,
        interestCents: 0,
        remainingPrincipalAfterCents: 0,
      }
    : computeNextMortgageInstallment({
        method: mortgage.method,
        remainingPrincipalCents: newRemainingPrincipalCents,
        annualRateBps: mortgage.annualRateBps,
        remainingMonths: newRemainingMonths,
      });

  const afterTotalInterest = paidOff
    ? accruedInterestCents
    : accruedInterestCents +
      computeTotalRemainingInterestCents({
        method: mortgage.method,
        remainingPrincipalCents: newRemainingPrincipalCents,
        annualRateBps: mortgage.annualRateBps,
        remainingMonths: newRemainingMonths,
      });

  return {
    prepayPrincipalCents: prepayP,
    accruedInterestCents,
    totalCashOutCents: prepayP + accruedInterestCents,
    interestDays,
    newRemainingPrincipalCents,
    newRemainingMonths,
    previousNextPaymentCents: beforeNext.paymentCents,
    newFirstMonthPaymentCents: afterNext.paymentCents,
    newFirstMonthPrincipalCents: afterNext.principalCents,
    newFirstMonthInterestCents: afterNext.interestCents,
    interestSavedCents: Math.max(0, beforeTotalInterest - afterTotalInterest),
    paidOff,
  };
}
