import type { SqlExecutor } from '../../db/types';
import { getMonthDateRange, getTodayIsoDate } from '../../shared/date/date';
import { traceWriteOperation, type TraceStep } from '../../shared/diagnostics/logger';
import { createId } from '../../shared/id/id';
import { formatCentsToYuan } from '../../shared/money/money';
import { findAccountById } from '../accounts/repository';
import { getAppSetting, setAppSetting } from '../settings/repository';
import { checkAccountTransactionRestriction } from '../transactions/rules';
import { findTransactionById } from '../transactions/repository';
import { createTransaction, deleteTransaction } from '../transactions/service';
import type { CreateTransactionInput, Transaction } from '../transactions/types';
import {
  computeNextMortgageInstallment,
  simulateMortgagePrepayment,
} from './mortgage-rules';
import {
  evaluateRecurringPostingWarnings,
  getPeriodKeyForDate,
  isPlanDueForDate,
  parseRecurringPlans,
  RECURRING_PLANS_SETTING_KEY,
  resolveSalaryPosting,
} from './rules';
import type {
  MortgagePrepaymentMode,
  RecurringPlan,
  RecurringPostingSnapshot,
  RecurringPostingWarning,
  SalaryAdjustmentInput,
} from './types';

export async function listRecurringPlans(db: SqlExecutor): Promise<RecurringPlan[]> {
  const raw = await getAppSetting(db, RECURRING_PLANS_SETTING_KEY);
  return parseRecurringPlans(raw);
}

export async function saveRecurringPlans(
  db: SqlExecutor,
  plans: readonly RecurringPlan[],
  options?: { event?: string; mergeInto?: TraceStep }
): Promise<void> {
  await setAppSetting(db, RECURRING_PLANS_SETTING_KEY, JSON.stringify(plans), undefined, {
    module: 'recurring',
    event: options?.event ?? 'recurring_plans_saved',
    mergeInto: options?.mergeInto,
  });
}

/**
 * 入账前提醒：同一还款月重复记录、已超过还款日、本月该账户已有同类支出。
 * 仅支出类计划（固定支出 / 房贷）需要查询本月流水，返回值交由用户二次确认。
 */
export async function getRecurringPostingWarnings(
  db: SqlExecutor,
  plan: RecurringPlan,
  todayIso: string = getTodayIsoDate()
): Promise<RecurringPostingWarning[]> {
  if (plan.kind !== 'fixed_expense' && plan.kind !== 'mortgage') {
    return evaluateRecurringPostingWarnings({ plan, todayIso, sameMonthExpenseCount: 0 });
  }

  const { start, end } = getMonthDateRange(todayIso.slice(0, 7));
  const params: (string | number)[] = [plan.accountId, start, end];
  let sql = `SELECT COUNT(*) AS count FROM transactions
     WHERE type = 'expense' AND account_id = ? AND occurred_on >= ? AND occurred_on <= ?`;
  if (plan.categoryId) {
    sql += ' AND category_id = ?';
    params.push(plan.categoryId);
  }
  const row = await db.getFirst<{ count: number }>(sql, params);
  return evaluateRecurringPostingWarnings({
    plan,
    todayIso,
    sameMonthExpenseCount: Number(row?.count ?? 0),
  });
}

/**
 * 周期入账统一编排：入账流水与「本期已入」标记在同一事务内提交，
 * 中断时整体回滚，重启后不会重复入账；全过程聚合为一条日志。
 */
async function postPlanAtomically(
  db: SqlExecutor,
  planId: string,
  options: {
    event: string;
    message: string;
    input: Record<string, unknown>;
    missingMessage: string;
    /** 默认记录可撤回快照；提前还款等非月供操作传 false */
    captureUndo?: boolean;
    build: (plan: RecurringPlan) => {
      transaction: CreateTransactionInput;
      next: RecurringPlan;
    };
  }
): Promise<{ plan: RecurringPlan; transaction: Transaction }> {
  let before: RecurringPlan | null = null;
  let after: RecurringPlan | null = null;
  return traceWriteOperation({
    module: 'recurring',
    event: options.event,
    message: options.message,
    context: () => ({ input: { planId, ...options.input }, before, after }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const plans = await listRecurringPlans(tx);
        const plan = plans.find((item) => item.id === planId);
        if (!plan) {
          throw new Error(options.missingMessage);
        }
        before = plan;
        const { transaction: input, next } = options.build(plan);
        const transaction = await createTransaction(tx, input, { mergeInto: step });
        let saved = next;
        if (
          options.captureUndo !== false &&
          (plan.kind === 'fixed_expense' || plan.kind === 'salary' || plan.kind === 'mortgage')
        ) {
          const snapshot: RecurringPostingSnapshot = {
            transactionId: transaction.id,
            kind: plan.kind,
            periodKey:
              next.lastPostedPeriod ?? getPeriodKeyForDate(transaction.occurredOn, plan.frequency),
            postedOn: transaction.occurredOn,
            amountCents: transaction.amountCents,
            previousLastPostedPeriod: plan.lastPostedPeriod,
            previousLastPostedDate: plan.lastPostedDate,
            previousAmountCents: plan.amountCents,
            ...(plan.mortgage ? { mortgageBefore: plan.mortgage } : {}),
          };
          saved = { ...next, lastPosting: snapshot };
        }
        after = saved;
        await saveRecurringPlans(
          tx,
          plans.map((item) => (item.id === planId ? saved : item)),
          { mergeInto: step }
        );
        return { plan: saved, transaction };
      }),
  });
}

export async function upsertRecurringPlan(
  db: SqlExecutor,
  input: Omit<RecurringPlan, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<RecurringPlan> {
  let before: RecurringPlan | null = null;
  let after: RecurringPlan | null = null;
  return traceWriteOperation({
    module: 'recurring',
    event: input.id ? 'plan_updated' : 'plan_created',
    message: input.id ? '更新周期账单计划' : '新增周期账单计划',
    context: () => ({
      input: {
        id: input.id ?? null,
        kind: input.kind,
        name: input.name,
        accountId: input.accountId,
        amountCents: input.amountCents,
        autoPost: input.autoPost,
      },
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
    }),
    run: async (step) => {
      const trimmedName = input.name.trim();
      if (!trimmedName) {
        throw new Error('请输入计划名称');
      }
      const account = await findAccountById(db, input.accountId);
      if (!account || account.isArchived) {
        throw new Error('所选账户不存在或已归档');
      }
      if (input.kind === 'credit_card') {
        if (account.templateType !== 'credit') {
          throw new Error('信用卡账单日历仅支持绑定信用账户');
        }
      } else {
        if (!account.isSelectable) {
          throw new Error('所选账户不可用于记账');
        }
        const txType = input.kind === 'salary' ? 'income' : 'expense';
        const restriction = checkAccountTransactionRestriction({
          templateType: account.templateType,
          accountName: account.name,
          txType,
          role: 'account',
        });
        if (restriction) {
          throw new Error(restriction);
        }
      }
      step('校验计划名称与账户约束', { kind: input.kind, accountId: account.id });

      const existing = await listRecurringPlans(db);
      const now = new Date().toISOString();

      if (input.id) {
        const idx = existing.findIndex((p) => p.id === input.id);
        if (idx >= 0) {
          before = existing[idx]!;
          const updated: RecurringPlan = {
            ...existing[idx]!,
            ...input,
            name: trimmedName,
            updatedAt: now,
          };
          // 编辑可能改动房贷本金/期数或金额，旧撤回快照不再可信
          delete updated.lastPosting;
          const next = [...existing];
          next[idx] = updated;
          after = updated;
          await saveRecurringPlans(db, next, { event: 'plan_updated', mergeInto: step });
          return updated;
        }
      }

      const created: RecurringPlan = {
        ...input,
        id: input.id ?? createId('rec'),
        name: trimmedName,
        createdAt: now,
        updatedAt: now,
      };
      after = created;
      await saveRecurringPlans(db, [created, ...existing], {
        event: 'plan_created',
        mergeInto: step,
      });
      return created;
    },
  });
}

export async function deleteRecurringPlan(db: SqlExecutor, id: string): Promise<void> {
  let before: RecurringPlan | null = null;
  await traceWriteOperation({
    module: 'recurring',
    event: 'plan_deleted',
    message: '删除周期账单计划',
    level: 'warn',
    context: () => ({ input: { id }, ...(before ? { before } : {}) }),
    run: async (step) => {
      const existing = await listRecurringPlans(db);
      before = existing.find((p) => p.id === id) ?? null;
      step('读取计划快照', { existed: before !== null });
      await saveRecurringPlans(
        db,
        existing.filter((p) => p.id !== id),
        { event: 'plan_deleted', mergeInto: step }
      );
    },
  });
}

/**
 * 固定周期支出当期入账（房租 / 宽带 / 订阅等），写入真实支出流水并标记当期幂等键。
 */
export async function postFixedExpensePlan(
  db: SqlExecutor,
  planId: string,
  occurredOn: string = getTodayIsoDate(),
  overrideAmountCents?: number,
  trigger: 'manual' | 'auto' = 'manual'
): Promise<{ plan: RecurringPlan; transaction: Transaction }> {
  return postPlanAtomically(db, planId, {
    event: 'fixed_expense_posted',
    message: trigger === 'auto' ? '固定支出自动入账' : '固定支出入账',
    input: { occurredOn, overrideAmountCents: overrideAmountCents ?? null, trigger },
    missingMessage: '周期计划不存在',
    build: (plan) => {
      if (plan.kind !== 'fixed_expense') {
        throw new Error('该计划不属于固定周期支出');
      }
      return {
        transaction: {
          type: 'expense',
          amountCents: overrideAmountCents ?? plan.amountCents,
          categoryId: plan.categoryId,
          accountId: plan.accountId,
          toAccountId: null,
          occurredOn,
          note: plan.note ? `${plan.name} · ${plan.note}` : plan.name,
        },
        next: {
          ...plan,
          lastPostedPeriod: getPeriodKeyForDate(occurredOn, plan.frequency),
          lastPostedDate: occurredOn,
          updatedAt: new Date().toISOString(),
        },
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
    build: (plan) => {
      if (plan.kind !== 'salary') {
        throw new Error('该计划不属于弹性月薪');
      }
      const resolved = resolveSalaryPosting({ plan, adjustment });
      return {
        transaction: {
          type: 'income',
          amountCents: resolved.netAmountCents,
          categoryId: plan.categoryId,
          accountId: plan.accountId,
          toAccountId: null,
          occurredOn: resolved.occurredOn,
          note: resolved.note,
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
  trigger: 'manual' | 'auto' = 'manual'
): Promise<{ plan: RecurringPlan; transaction: Transaction }> {
  return postPlanAtomically(db, planId, {
    event: 'mortgage_posted',
    message: trigger === 'auto' ? '房贷月供自动入账' : '房贷月供入账',
    input: { occurredOn, trigger },
    missingMessage: '房贷计划不存在',
    build: (plan) => {
      if (plan.kind !== 'mortgage' || !plan.mortgage) {
        throw new Error('该计划不属于房贷还款');
      }
      if (plan.mortgage.remainingPrincipalCents <= 0 || plan.mortgage.remainingMonths <= 0) {
        throw new Error('该房贷已全部结清');
      }
      const preview = computeNextMortgageInstallment({
        method: plan.mortgage.method,
        remainingPrincipalCents: plan.mortgage.remainingPrincipalCents,
        annualRateBps: plan.mortgage.annualRateBps,
        remainingMonths: plan.mortgage.remainingMonths,
      });
      return {
        transaction: {
          type: 'expense',
          amountCents: preview.paymentCents,
          categoryId: plan.categoryId,
          accountId: plan.accountId,
          toAccountId: null,
          occurredOn,
          note: `${plan.name}月供（本金 ${formatCentsToYuan(preview.principalCents)} + 利息 ${formatCentsToYuan(preview.interestCents)}）`,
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
      };
    },
  });
}

/**
 * 撤回最近一次周期入账：
 * 同一事务内删除对应流水（自动回滚账户余额与关联退款）并恢复计划的
 * 上次入账标记、金额与房贷本息状态，避免误记一笔月供后无法还原。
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
 * 执行房贷提前还款：
 * 1. 按试算结果写入一笔真实支出（提前还本 + 当期按日结清利息）；
 * 2. 自动更新房贷剩余本金、剩余期数与上次计息日，立即生效次月新月供。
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
    build: (plan) => {
      if (plan.kind !== 'mortgage' || !plan.mortgage) {
        throw new Error('该计划不属于房贷还款');
      }
      if (params.prepayPrincipalCents <= 0) {
        throw new Error('提前还本金额须大于 0');
      }
      const sim = simulateMortgagePrepayment({
        mortgage: plan.mortgage,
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
          note: `${plan.name}提前还款-${modeLabel}（还本 ${formatCentsToYuan(sim.prepayPrincipalCents)} + 结息 ${formatCentsToYuan(sim.accruedInterestCents)}）`,
        },
        next: {
          ...plan,
          amountCents: sim.newFirstMonthPaymentCents,
          lastPostedDate: params.occurredOn,
          // 提前还款已改写本金/期数，旧的月供撤回快照失效，必须清除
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
 * 启动时静默运行到期自动记账：仅对启用且开启 autoPost 的计划幂等执行，
 * 单个计划失败不影响其他计划与启动；失败原因由入账编排统一记入诊断日志。
 */
export async function processAutoDueRecurringPlans(
  db: SqlExecutor,
  todayIso: string = getTodayIsoDate()
): Promise<{ postedCount: number }> {
  const plans = await listRecurringPlans(db);
  let postedCount = 0;

  for (const plan of plans) {
    if (!plan.autoPost || !isPlanDueForDate(plan, todayIso)) {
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
          {
            occurredOn: todayIso,
            deductionCents: 0,
            bonusCents: 0,
          },
          'auto'
        );
        postedCount += 1;
      } else if (plan.kind === 'mortgage') {
        await postMortgageInstallment(db, plan.id, todayIso, 'auto');
        postedCount += 1;
      }
    } catch {
      // 如关联账户已归档或被删除：日志已由 postPlanAtomically 记录，这里不阻塞启动
    }
  }

  return { postedCount };
}
