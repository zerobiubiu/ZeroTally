import type { SqlExecutor } from '../../../db/types';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { getMonthDateRange, getTodayIsoDate } from '../../../shared/date/date';
import { traceWriteOperation, type TraceStep } from '../../../shared/diagnostics/logger';
import { findAccountById } from '../../accounts/repository';
import type { Account } from '../../accounts/types';
import { getAppSetting, setAppSetting } from '../../settings/repository';
import { createTransaction } from '../../transactions/service';
import type { CreateTransactionInput, Transaction } from '../../transactions/types';
import { getEffectiveDeductAccountIds } from '../deduct-order-rules';
import {
  evaluateRecurringPostingWarnings,
  getPeriodKeyForDate,
  isPlanDueForDate,
  parseRecurringPlans,
  RECURRING_PLANS_SETTING_KEY,
} from '../rules';
import type {
  RecurringPlan,
  RecurringPostingSnapshot,
  RecurringPostingWarning,
} from '../types';

export async function listRecurringPlans(db: SqlExecutor): Promise<RecurringPlan[]> {
  const raw = await getAppSetting(db, RECURRING_PLANS_SETTING_KEY);
  return parseRecurringPlans(raw);
}

/** 只读统计：当前已到执行日且尚未入账的固定支出 / 房贷计划数（供设置抽屉状态摘要） */
export async function getPendingRecurringCount(
  db: SqlExecutor,
  todayIso: string = getTodayIsoDate()
): Promise<number> {
  const plans = await listRecurringPlans(db);
  return plans.filter(
    (plan) =>
      (plan.kind === 'fixed_expense' || plan.kind === 'mortgage') &&
      isPlanDueForDate(plan, todayIso)
  ).length;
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
 */
export async function getRecurringPostingWarnings(
  db: SqlExecutor,
  plan: RecurringPlan,
  todayIso: string = getTodayIsoDate(),
  targetAccountId?: string
): Promise<RecurringPostingWarning[]> {
  if (plan.kind !== 'fixed_expense' && plan.kind !== 'mortgage') {
    return evaluateRecurringPostingWarnings({ plan, todayIso, sameMonthExpenseCount: 0 });
  }

  const { start, end } = getMonthDateRange(todayIso.slice(0, 7));
  const candidateIds =
    plan.deductMode === 'manual'
      ? targetAccountId
        ? [targetAccountId]
        : []
      : getEffectiveDeductAccountIds(plan);
  if (candidateIds.length === 0) {
    return evaluateRecurringPostingWarnings({ plan, todayIso, sameMonthExpenseCount: 0 });
  }
  const placeholders = candidateIds.map(() => '?').join(', ');
  const params: (string | number)[] = [...candidateIds, start, end];
  let sql = `SELECT COUNT(*) AS count FROM transactions
     WHERE type = 'expense' AND account_id IN (${placeholders}) AND occurred_on >= ? AND occurred_on <= ?`;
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
 * 周期入账统一编排：入账流水与「本期已入」标记在同一事务内提交。
 */
export async function postPlanAtomically(
  db: SqlExecutor,
  planId: string,
  options: {
    event: string;
    message: string;
    input: Record<string, unknown>;
    missingMessage: string;
    captureUndo?: boolean;
    overrideAccountId?: string;
    build: (
      plan: RecurringPlan,
      accountCurrency: CurrencyCode,
      accountsById: ReadonlyMap<string, Account>
    ) => {
      transaction: CreateTransactionInput;
      next: RecurringPlan;
      switchedAccount?: { fromName: string; toName: string };
    };
  }
): Promise<{
  plan: RecurringPlan;
  transaction: Transaction;
  switchedAccount?: { fromName: string; toName: string };
}> {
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
        const accountIds = Array.from(
          new Set([
            ...getEffectiveDeductAccountIds(plan),
            ...(options.overrideAccountId ? [options.overrideAccountId] : []),
          ])
        );
        const accountsById = new Map<string, Account>();
        for (const id of accountIds) {
          const acc = await findAccountById(tx, id);
          if (acc) {
            accountsById.set(acc.id, acc);
          }
        }
        const primaryAccount =
          (options.overrideAccountId ? accountsById.get(options.overrideAccountId) : null) ??
          accountsById.get(plan.accountId) ??
          null;
        const accountCurrency = normalizeCurrencyCode(primaryAccount?.currency);
        const {
          transaction: input,
          next,
          switchedAccount,
        } = options.build(plan, accountCurrency, accountsById);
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
        return { plan: saved, transaction, ...(switchedAccount ? { switchedAccount } : {}) };
      }),
  });
}
