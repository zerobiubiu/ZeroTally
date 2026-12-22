import type { CurrencyCode } from '../../../shared/currency/currency';
import { isValidIsoDate, shiftMonthKey } from '../../../shared/date/date';
import {
  buildMortgageSchedule,
  normalizeMortgageRateAdjustments,
  resolveMortgageScheduleStartIso,
} from '../mortgage-rules';
import { getPeriodKeyForDate, resolvePlanMonthOfCycle } from '../rules';
import type { RecurringPlan } from '../types';
import type {
  AnnualFixedExpenseItem,
  AnnualFixedExpenseSummary,
  CashflowMonthForecast,
  CashflowReport,
  ForecastOccurrence,
} from './types';

const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function monthDays(monthKey: string): number {
  const year = Number(monthKey.slice(0, 4));
  const month = Number(monthKey.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 返回指定日期所在 ISO 周的周一 YYYY-MM-DD。 */
function mondayOfWeek(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const weekday = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - (weekday - 1));
  return d.toISOString().slice(0, 10);
}

/**
 * 计算单个周期计划在某自然月内的预计发生项：
 * - 跳过 disabled / credit_card / 创建月之前的月份；
 * - excludePosted=true 用于未来预测：跳过已匹配 lastPostedPeriod 的周期，避免重复计算；
 * - excludePosted=false 用于年度固定支出汇总（统计全年计划总额，含已发生月份）。
 */
export function buildPlanOccurrencesInMonth(params: {
  plan: RecurringPlan;
  monthKey: string;
  todayIso: string;
  excludePosted: boolean;
}): ForecastOccurrence[] {
  const { plan, monthKey, todayIso, excludePosted } = params;
  if (
    !MONTH_KEY_PATTERN.test(monthKey) ||
    !isValidIsoDate(todayIso) ||
    !plan.enabled ||
    plan.kind === 'credit_card'
  ) {
    return [];
  }
  const planStartMonth = plan.createdAt.slice(0, 7);
  if (MONTH_KEY_PATTERN.test(planStartMonth) && monthKey < planStartMonth) {
    return [];
  }
  const currentMonthKey = todayIso.slice(0, 7);
  const kind: ForecastOccurrence['kind'] =
    plan.kind === 'salary'
      ? 'salary'
      : plan.kind === 'mortgage'
        ? 'mortgage'
        : plan.isSubscription
          ? 'subscription'
          : 'fixed_expense';
  const direction = plan.kind === 'salary' ? 'income' : 'expense';
  const maxDay = monthDays(monthKey);
  const month = Number(monthKey.slice(5, 7));
  const dayOfCycle = Math.max(1, Math.min(28, Math.trunc(plan.dayOfCycle)));
  const isPostedPeriod = (occurredOn: string): boolean =>
    excludePosted && plan.lastPostedPeriod === getPeriodKeyForDate(occurredOn, plan.frequency);

  if (plan.kind === 'mortgage' && plan.mortgage) {
    if (plan.mortgage.remainingPrincipalCents <= 0 || plan.mortgage.remainingMonths <= 0) {
      return [];
    }
    const schedule = buildMortgageSchedule({
      method: plan.mortgage.method,
      remainingPrincipalCents: plan.mortgage.remainingPrincipalCents,
      annualRateBps: plan.mortgage.annualRateBps,
      remainingMonths: plan.mortgage.remainingMonths,
      dayOfCycle,
      startFromIso: resolveMortgageScheduleStartIso({
        lastPaymentDate: plan.mortgage.lastPaymentDate,
        todayIso,
        dayOfCycle,
      }),
      rateAdjustments: normalizeMortgageRateAdjustments(plan.mortgage.rateAdjustments),
    });
    return schedule
      .filter((item) => item.dueOn.slice(0, 7) === monthKey && !isPostedPeriod(item.dueOn))
      .map((item) => ({
        planId: plan.id,
        name: plan.name,
        kind,
        direction,
        amountCents: item.paymentCents,
        occurredOn: item.dueOn,
      }));
  }

  const occurrences: ForecastOccurrence[] = [];
  const pushOccurrence = (occurredOn: string): void => {
    if (isPostedPeriod(occurredOn) || plan.amountCents <= 0) return;
    occurrences.push({
      planId: plan.id,
      name: plan.name,
      kind,
      direction,
      amountCents: plan.amountCents,
      occurredOn,
    });
  };

  if (plan.frequency === 'monthly') {
    const day = Math.min(dayOfCycle, maxDay);
    pushOccurrence(`${monthKey}-${pad2(day)}`);
    return occurrences;
  }

  if (plan.frequency === 'yearly') {
    const targetMonth = resolvePlanMonthOfCycle(plan) ?? 1;
    const day = Math.min(dayOfCycle, maxDay);
    if (month === targetMonth) {
      pushOccurrence(`${monthKey}-${pad2(day)}`);
    } else if (excludePosted && monthKey === currentMonthKey && month > targetMonth) {
      // 已过本年度触发月份且尚未入账：预测视图沿用现有到期判定，在本月显示为待入账
      pushOccurrence(todayIso);
    }
    return occurrences;
  }

  if (plan.frequency === 'quarterly') {
    const targetMonthInQuarter = resolvePlanMonthOfCycle(plan) ?? 1;
    const monthInQuarter = ((month - 1) % 3) + 1;
    const day = Math.min(dayOfCycle, maxDay);
    if (monthInQuarter === targetMonthInQuarter) {
      pushOccurrence(`${monthKey}-${pad2(day)}`);
    } else if (
      excludePosted &&
      monthKey === currentMonthKey &&
      monthInQuarter > targetMonthInQuarter
    ) {
      pushOccurrence(todayIso);
    }
    return occurrences;
  }

  // weekly：按 ISO 周迭代；当前周的未入账项目显示为今天（与现有到期判定一致），不补提更早周
  if (plan.frequency === 'weekly') {
    const targetWeekday = Math.max(1, Math.min(7, Math.trunc(plan.dayOfCycle)));
    const weekStart = mondayOfWeek(todayIso);
    const todayWeekday = ((new Date(`${todayIso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    for (let day = 1; day <= maxDay; day += 1) {
      const dateIso = `${monthKey}-${pad2(day)}`;
      const weekday = ((new Date(`${dateIso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
      if (weekday !== targetWeekday) continue;
      if (monthKey !== currentMonthKey) {
        pushOccurrence(dateIso);
        continue;
      }
      if (dateIso < weekStart) continue;
      if (dateIso > todayIso) {
        pushOccurrence(dateIso);
      } else if (todayWeekday >= targetWeekday) {
        pushOccurrence(todayIso);
      } else {
        pushOccurrence(dateIso);
      }
    }
    return occurrences;
  }

  return occurrences;
}

/**
 * 构建自当前月起的未来现金流预测（默认 12 个月）与当前自然年固定支出汇总。
 * 全部周期计划（含带 isSubscription 标记的订阅）共用同一份 recurring_plans_v1，且只计算一次。
 */
export function buildCashflowForecast(params: {
  plans: readonly RecurringPlan[];
  todayIso: string;
  horizonMonths?: number;
  /** 每项计划的金额所属币种（按关联账户）；缺省 CNY */
  currencyOf?: (plan: RecurringPlan) => CurrencyCode;
  /** 折算到基准币用于汇总展示；缺省原值累加 */
  convertToBase?: (cents: number, currency: CurrencyCode) => number;
}): CashflowReport {
  const { plans, todayIso } = params;
  const currencyOf = params.currencyOf ?? (() => 'CNY' as CurrencyCode);
  const convertToBase = params.convertToBase ?? ((cents: number) => cents);
  const horizon =
    params.horizonMonths !== undefined && Number.isInteger(params.horizonMonths)
      ? Math.max(1, Math.min(24, params.horizonMonths))
      : 12;
  const currentMonthKey = todayIso.slice(0, 7);
  const monthKeys: string[] = [];
  for (let i = 0; i < horizon; i += 1) {
    monthKeys.push(shiftMonthKey(currentMonthKey, i));
  }

  let cumulativeNetCents = 0;
  let totalIncomeCents = 0;
  let totalExpenseCents = 0;
  const months: CashflowMonthForecast[] = monthKeys.map((monthKey) => {
    const items: ForecastOccurrence[] = [];
    for (const plan of plans) {
      const planCurrency = currencyOf(plan);
      const occurrences = buildPlanOccurrencesInMonth({
        plan,
        monthKey,
        todayIso,
        excludePosted: true,
      }).map((item) => ({
        ...item,
        amountCents: convertToBase(item.amountCents, planCurrency),
      }));
      items.push(...occurrences);
    }
    items.sort((a, b) =>
      a.occurredOn === b.occurredOn
        ? a.name.localeCompare(b.name)
        : a.occurredOn.localeCompare(b.occurredOn)
    );
    let incomeCents = 0;
    let expenseCents = 0;
    for (const item of items) {
      if (item.direction === 'income') incomeCents += item.amountCents;
      else expenseCents += item.amountCents;
    }
    const netCents = incomeCents - expenseCents;
    cumulativeNetCents += netCents;
    totalIncomeCents += incomeCents;
    totalExpenseCents += expenseCents;
    return {
      monthKey,
      incomeCents,
      expenseCents,
      netCents,
      cumulativeNetCents,
      items,
    };
  });

  const year = Number(todayIso.slice(0, 4));
  const yearMonths = Array.from({ length: 12 }, (_, idx) => `${year}-${pad2(idx + 1)}`);
  const annualMap = new Map<string, AnnualFixedExpenseItem>();
  for (const plan of plans) {
    if (!plan.enabled || (plan.kind !== 'fixed_expense' && plan.kind !== 'mortgage')) {
      continue;
    }
    let occurrences = 0;
    let totalCents = 0;
    const planCurrency = currencyOf(plan);
    for (const monthKey of yearMonths) {
      const items = buildPlanOccurrencesInMonth({
        plan,
        monthKey,
        todayIso,
        excludePosted: false,
      });
      for (const item of items) {
        if (item.amountCents > 0) {
          occurrences += 1;
          totalCents += convertToBase(item.amountCents, planCurrency);
        }
      }
    }
    if (occurrences === 0 || totalCents <= 0) continue;
    annualMap.set(plan.id, {
      planId: plan.id,
      name: plan.name,
      kind: plan.kind,
      isSubscription: plan.isSubscription === true,
      occurrences,
      totalCents,
    });
  }
  const annualItems = Array.from(annualMap.values()).sort((a, b) => b.totalCents - a.totalCents);
  const annualFixedExpense: AnnualFixedExpenseSummary = {
    year,
    totalCents: annualItems.reduce((sum, item) => sum + item.totalCents, 0),
    items: annualItems,
  };

  return {
    todayIso,
    months,
    totalIncomeCents,
    totalExpenseCents,
    totalNetCents: totalIncomeCents - totalExpenseCents,
    annualFixedExpense,
  };
}
