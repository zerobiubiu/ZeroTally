import type { SqlExecutor } from '../../../db/types';
import { getTodayIsoDate } from '../../../shared/date/date';
import { traceWriteOperation } from '../../../shared/diagnostics/logger';
import { formatCentsToYuan } from '../../../shared/money/money';
import { findTransactionById } from '../../transactions/repository';
import { MAX_TRANSACTION_NOTE_LENGTH } from '../../transactions/rules';
import { deleteTransaction } from '../../transactions/service';
import type { Transaction } from '../../transactions/types';
import { resolveOrderedDebitAccount } from '../deduct-order-rules';
import {
  computeNextMortgageInstallment,
  normalizeMortgageRateAdjustments,
  resolveMortgageAnnualRateBps,
  simulateMortgagePrepayment,
} from '../mortgage-rules';
import {
  getPeriodKeyForDate,
  isPlanDueForDate,
  resolveSalaryPosting,
} from '../rules';
import type {
  MortgagePrepaymentMode,
  RecurringPlan,
  SalaryAdjustmentInput,
} from '../types';
import { listRecurringPlans, postPlanAtomically, saveRecurringPlans } from './store';

/**
 * 固定周期支出当期入账（房租 / 宽带 / 订阅等），写入真实支出流水并标记当期幂等键。
 */
export async function postFixedExpensePlan(
  db: SqlExecutor,
  planId: string,
  occurredOn: string = getTodayIsoDate(),
  overrideAmountCents?: number,
  trigger: 'manual' | 'auto' = 'manual',
  overrideAccountId?: string
): Promise<{
  plan: RecurringPlan;
  transaction: Transaction;
  switchedAccount?: { fromName: string; toName: string };
}> {
  return postPlanAtomically(db, planId, {
    event: 'fixed_expense_posted',
    message: trigger === 'auto' ? '固定支出自动入账' : '固定支出入账',
    input: {
      occurredOn,
      overrideAmountCents: overrideAmountCents ?? null,
      trigger,
      overrideAccountId: overrideAccountId ?? null,
    },
    missingMessage: '周期计划不存在',
    overrideAccountId,
    build: (plan, _currency, accountsById) => {
      if (plan.kind !== 'fixed_expense') {
        throw new Error('该计划不属于固定周期支出');
      }
      const amountCents = overrideAmountCents ?? plan.amountCents;
      const resolved = resolveOrderedDebitAccount({
        plan,
        amountCents,
        accountsById,
        overrideAccountId,
      });
      const baseNote = plan.note ? `${plan.name} · ${plan.note}` : plan.name;
      const finalNote = resolved.switched
        ? `${baseNote} · ${resolved.switchedFromName}余额不足改扣${resolved.account.name}`
        : baseNote;
      return {
        transaction: {
          type: 'expense',
          amountCents,
          categoryId: plan.categoryId,
          accountId: resolved.account.id,
          toAccountId: null,
          occurredOn,
          note: finalNote.slice(0, MAX_TRANSACTION_NOTE_LENGTH),
        },
        next: {
          ...plan,
          lastPostedPeriod: getPeriodKeyForDate(occurredOn, plan.frequency),
          lastPostedDate: occurredOn,
          updatedAt: new Date().toISOString(),
        },
        ...(resolved.switched && resolved.switchedFromName
          ? {
              switchedAccount: {
                fromName: resolved.switchedFromName,
                toName: resolved.account.name,
              },
            }
          : {}),
      };
    },
  });
}

/**
 * 弹性月薪入账：支持提前/延时发放日期及当月扣款/加项动态核算实发金额。
 */
export async function postSalaryPlan(
  db: SqlExecutor,
  planId: string,
  adjustment: SalaryAdjustmentInput,
  trigger: 'manual' | 'auto' = 'manual'
): Promise<{ plan: RecurringPlan; transaction: Transaction }> {
  return postPlanAtomically(db, planId, {
    event: 'salary_posted',
    message: trigger === 'auto' ? '月薪自动入账' : '月薪入账',
    input: { ...adjustment, trigger },
    missingMessage: '薪资计划不存在',
    build: (plan, accountCurrency) => {
      if (plan.kind !== 'salary') {
        throw new Error('该计划不属于弹性月薪');
      }
      const resolved = resolveSalaryPosting({ plan, adjustment, currency: accountCurrency });
      return {
        transaction: {
          type: 'income',
          amountCents: resolved.netAmountCents,
          categoryId: plan.categoryId,
          accountId: plan.accountId,
          toAccountId: null,
          occurredOn: resolved.occurredOn,
          note: resolved.note.slice(0, MAX_TRANSACTION_NOTE_LENGTH),
        },
        next: {
          ...plan,
          lastPostedPeriod: getPeriodKeyForDate(resolved.occurredOn, 'monthly'),
          lastPostedDate: resolved.occurredOn,
          updatedAt: new Date().toISOString(),
        },
      };
    },
  });
}

/**
 * 房贷按期记账：自动按等额本息/等额本金拆解当期本息写入支出流水，并扣减剩余本金与剩余期数 1 期。
 */
export async function postMortgageInstallment(
  db: SqlExecutor,
  planId: string,
  occurredOn: string = getTodayIsoDate(),
  trigger: 'manual' | 'auto' = 'manual',
  overrideAccountId?: string
): Promise<{
  plan: RecurringPlan;
  transaction: Transaction;
  switchedAccount?: { fromName: string; toName: string };
}> {
  return postPlanAtomically(db, planId, {
    event: 'mortgage_posted',
    message: trigger === 'auto' ? '房贷月供自动入账' : '房贷月供入账',
    input: { occurredOn, trigger, overrideAccountId: overrideAccountId ?? null },
    missingMessage: '房贷计划不存在',
    overrideAccountId,
    build: (plan, accountCurrency, accountsById) => {
      if (plan.kind !== 'mortgage' || !plan.mortgage) {
        throw new Error('该计划不属于房贷还款');
      }
      if (plan.mortgage.remainingPrincipalCents <= 0 || plan.mortgage.remainingMonths <= 0) {
        throw new Error('该房贷已全部结清');
      }
      const preview = computeNextMortgageInstallment({
        method: plan.mortgage.method,
        remainingPrincipalCents: plan.mortgage.remainingPrincipalCents,
        annualRateBps: resolveMortgageAnnualRateBps(
          plan.mortgage.annualRateBps,
          normalizeMortgageRateAdjustments(plan.mortgage.rateAdjustments),
          occurredOn.slice(0, 7)
        ),
        remainingMonths: plan.mortgage.remainingMonths,
      });
      const resolved = resolveOrderedDebitAccount({
        plan,
        amountCents: preview.paymentCents,
        accountsById,
        overrideAccountId,
      });
      const baseNote = `${plan.name}月供（本金 ${formatCentsToYuan(preview.principalCents, accountCurrency)} + 利息 ${formatCentsToYuan(preview.interestCents, accountCurrency)}）`;
      const finalNote = resolved.switched
        ? `${baseNote} · ${resolved.switchedFromName}余额不足改扣${resolved.account.name}`
        : baseNote;
      return {
        transaction: {
          type: 'expense',
          amountCents: preview.paymentCents,
          categoryId: plan.categoryId,
          accountId: resolved.account.id,
          toAccountId: null,
          occurredOn,
          note: finalNote.slice(0, MAX_TRANSACTION_NOTE_LENGTH),
        },
        next: {
          ...plan,
          amountCents: preview.paymentCents,
          lastPostedPeriod: getPeriodKeyForDate(occurredOn, 'monthly'),
          lastPostedDate: occurredOn,
          mortgage: {
            ...plan.mortgage,
            remainingPrincipalCents: preview.remainingPrincipalAfterCents,
            remainingMonths:
              preview.remainingPrincipalAfterCents === 0
                ? 0
                : Math.max(0, plan.mortgage.remainingMonths - 1),
            lastPaymentDate: occurredOn,
          },
          updatedAt: new Date().toISOString(),
        },
        ...(resolved.switched && resolved.switchedFromName
          ? {
              switchedAccount: {
                fromName: resolved.switchedFromName,
                toName: resolved.account.name,
              },
            }
          : {}),
      };
    },
  });
}

/**
 * 撤回最近一次周期入账：同一事务内删除对应流水并恢复计划的上次入账标记与房贷状态。
 */
export async function undoLastRecurringPosting(
  db: SqlExecutor,
  planId: string
): Promise<{ plan: RecurringPlan; transactionId: string; transactionRemoved: boolean }> {
  let before: RecurringPlan | null = null;
  let after: RecurringPlan | null = null;
  return traceWriteOperation({
    module: 'recurring',
    event: 'posting_reverted',
    message: '撤回周期账单入账',
    level: 'warn',
    context: () => ({ input: { planId }, before, after }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const plans = await listRecurringPlans(tx);
        const plan = plans.find((item) => item.id === planId);
        if (!plan) {
          throw new Error('周期计划不存在');
        }
        const snapshot = plan.lastPosting;
        if (!snapshot) {
          throw new Error('没有可撤回的入账记录');
        }
        before = plan;
        const existing = await findTransactionById(tx, snapshot.transactionId);
        step('读取待撤回入账快照', {
          transactionId: snapshot.transactionId,
          transactionExists: existing !== null,
        });
        if (existing) {
          await deleteTransaction(tx, snapshot.transactionId);
        }

        const restored: RecurringPlan = {
          ...plan,
          amountCents: snapshot.previousAmountCents,
          lastPostedPeriod: snapshot.previousLastPostedPeriod,
          lastPostedDate: snapshot.previousLastPostedDate,
          ...(snapshot.mortgageBefore ? { mortgage: snapshot.mortgageBefore } : {}),
          updatedAt: new Date().toISOString(),
        };
        delete restored.lastPosting;
        after = restored;
        await saveRecurringPlans(
          tx,
          plans.map((item) => (item.id === planId ? restored : item)),
          { event: 'posting_reverted', mergeInto: step }
        );
        return {
          plan: restored,
          transactionId: snapshot.transactionId,
          transactionRemoved: existing !== null,
        };
      }),
  });
}

/**
 * 执行房贷提前还款：写入真实支出并更新房贷剩余本金与期数。
 */
export async function executeMortgagePrepayment(
  db: SqlExecutor,
  planId: string,
  params: {
    prepayPrincipalCents: number;
    interestDays: number;
    mode: MortgagePrepaymentMode;
    occurredOn: string;
    accountId?: string;
  }
): Promise<{
  plan: RecurringPlan;
  transaction: Transaction;
  simulation: ReturnType<typeof simulateMortgagePrepayment>;
}> {
  let simulation: ReturnType<typeof simulateMortgagePrepayment> | null = null;
  const result = await postPlanAtomically(db, planId, {
    event: 'mortgage_prepaid',
    message: '房贷提前还款',
    input: { ...params },
    missingMessage: '房贷计划不存在',
    captureUndo: false,
    build: (plan, accountCurrency) => {
      if (plan.kind !== 'mortgage' || !plan.mortgage) {
        throw new Error('该计划不属于房贷还款');
      }
      if (plan.mortgage.remainingPrincipalCents <= 0 || plan.mortgage.remainingMonths <= 0) {
        throw new Error('该房贷已全部结清');
      }
      if (params.prepayPrincipalCents <= 0) {
        throw new Error('提前还本金额须大于 0');
      }
      const effectiveRateBps = resolveMortgageAnnualRateBps(
        plan.mortgage.annualRateBps,
        normalizeMortgageRateAdjustments(plan.mortgage.rateAdjustments),
        params.occurredOn.slice(0, 7)
      );
      const sim = simulateMortgagePrepayment({
        mortgage: { ...plan.mortgage, annualRateBps: effectiveRateBps },
        prepayPrincipalCents: params.prepayPrincipalCents,
        interestDays: params.interestDays,
        mode: params.mode,
      });
      simulation = sim;
      const modeLabel = params.mode === 'shorten_term' ? '缩短期限' : '减少月供';
      return {
        transaction: {
          type: 'expense',
          amountCents: sim.totalCashOutCents,
          categoryId: plan.categoryId,
          accountId: params.accountId ?? plan.accountId,
          toAccountId: null,
          occurredOn: params.occurredOn,
          note: `${plan.name}提前还款-${modeLabel}（还本 ${formatCentsToYuan(sim.prepayPrincipalCents, accountCurrency)} + 结息 ${formatCentsToYuan(sim.accruedInterestCents, accountCurrency)}）`.slice(
            0,
            MAX_TRANSACTION_NOTE_LENGTH
          ),
        },
        next: {
          ...plan,
          amountCents: sim.newFirstMonthPaymentCents,
          lastPostedDate: params.occurredOn,
          lastPosting: undefined,
          mortgage: {
            ...plan.mortgage,
            remainingPrincipalCents: sim.newRemainingPrincipalCents,
            remainingMonths: sim.newRemainingMonths,
            lastPaymentDate: params.occurredOn,
          },
          updatedAt: new Date().toISOString(),
        },
      };
    },
  });
  return { ...result, simulation: simulation! };
}

/**
 * 启动时静默运行到期自动记账。
 */
export async function processAutoDueRecurringPlans(
  db: SqlExecutor,
  todayIso: string = getTodayIsoDate()
): Promise<{ postedCount: number }> {
  const plans = await listRecurringPlans(db);
  let postedCount = 0;

  for (const plan of plans) {
    if (!plan.autoPost || plan.deductMode === 'manual' || !isPlanDueForDate(plan, todayIso)) {
      continue;
    }
    try {
      if (plan.kind === 'fixed_expense') {
        await postFixedExpensePlan(db, plan.id, todayIso, undefined, 'auto');
        postedCount += 1;
      } else if (plan.kind === 'salary') {
        await postSalaryPlan(
          db,
          plan.id,
          { occurredOn: todayIso, deductionCents: 0, bonusCents: 0 },
          'auto'
        );
        postedCount += 1;
      } else if (plan.kind === 'mortgage') {
        await postMortgageInstallment(db, plan.id, todayIso, 'auto');
        postedCount += 1;
      }
    } catch {
      // 日志已由 postPlanAtomically 记录，不阻塞启动
    }
  }

  return { postedCount };
}
