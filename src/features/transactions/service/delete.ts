import type { SqlExecutor } from '../../../db/types';
import { traceWriteOperation, type TraceStep } from '../../../shared/diagnostics/logger';
import {
  applyAccountBalanceDelta,
  deleteAccountRow,
  findAccountById,
  findAllAccounts,
} from '../../accounts/repository';
import { assertSpendableAccountRemains } from '../../accounts/rules';
import { accountLogSnapshot } from '../../accounts/service';
import type { Account } from '../../accounts/types';
import { parseRecurringPlans, RECURRING_PLANS_SETTING_KEY } from '../../recurring/rules';
import {
  listRawReimbursementRecords,
  saveRawReimbursementRecords,
} from '../../reimbursement/repository';
import type { ReimbursementRecord } from '../../reimbursement/types';
import { getAppSetting, setAppSetting } from '../../settings/repository';
import {
  deleteTransactionRow,
  findAllTransactions,
  findRefundRowsByOriginalId,
  findRepaymentFeeRows,
  findTransactionById,
  insertTransactionRow,
} from '../repository';
import {
  collectCascadeRemovals,
  computeBalanceDeltas,
  invertBalanceDeltas,
  mergeBalanceDeltas,
  sortForDeletion,
} from '../rules';
import type { BalanceDelta, Transaction } from '../types';
import {
  transactionLogSnapshot,
  readBalanceSnapshots,
} from './shared';

/**
 * 事务内联动清理或回退报销记录：
 * - 被删流水命中原支出 `transactionId` 时移除对应报销记录；
 * - 被删流水命中核销流水 `settlementTransactionId` 时将报销记录回退为待报销并清空核销字段。
 */
async function reconcileReimbursementsOnDeletedTransactions(
  tx: SqlExecutor,
  deletedIds: ReadonlySet<string>,
  now: string,
  mergeInto: TraceStep
): Promise<void> {
  if (deletedIds.size === 0) {
    return;
  }
  const records = await listRawReimbursementRecords(tx);
  if (records.length === 0) {
    return;
  }

  let changed = false;
  const nextRecords: ReimbursementRecord[] = [];
  for (const record of records) {
    if (deletedIds.has(record.transactionId)) {
      changed = true;
      continue;
    }
    if (record.settlementTransactionId !== null && deletedIds.has(record.settlementTransactionId)) {
      changed = true;
      nextRecords.push({
        ...record,
        status: 'pending',
        settledCents: 0,
        settlementMode: null,
        settlementTransactionId: null,
        settledOn: null,
        settledAccountId: null,
        updatedAt: now,
      });
      continue;
    }
    nextRecords.push(record);
  }

  if (changed) {
    await saveRawReimbursementRecords(tx, nextRecords, {
      event: 'reimbursement_reconciled_on_delete',
      mergeInto,
    });
  }
}

/**
 * 事务内停用绑定被删账户的周期账单计划（覆盖 accountId 与兼容扩展的 toAccountId 字段）。
 */
async function disableRecurringPlansForDeletedAccount(
  tx: SqlExecutor,
  accountId: string,
  now: string,
  mergeInto: TraceStep
): Promise<void> {
  const raw = await getAppSetting(tx, RECURRING_PLANS_SETTING_KEY);
  if (raw === null) {
    return;
  }
  const plans = parseRecurringPlans(raw);
  if (plans.length === 0) {
    return;
  }

  let changed = false;
  const nextPlans = plans.map((plan) => {
    const toAccountId = (plan as unknown as { toAccountId?: unknown }).toAccountId;
    const referencesAccount = plan.accountId === accountId || toAccountId === accountId;
    if (referencesAccount && plan.enabled) {
      changed = true;
      return { ...plan, enabled: false, updatedAt: now };
    }
    return plan;
  });

  if (changed) {
    await setAppSetting(tx, RECURRING_PLANS_SETTING_KEY, JSON.stringify(nextPlans), now, {
      module: 'recurring',
      event: 'recurring_plans_disabled_on_account_delete',
      mergeInto,
    });
  }
}

/**
 * 恢复一笔刚被删除的普通账目（保留原 ID，供底部撤销条原样回滚）。
 * 仅用于无关联退款/手续费/报销的普通支出、收入或转账，恢复后重新应用余额增量。
 */
export async function restoreTransaction(
  db: SqlExecutor,
  snapshot: Transaction
): Promise<Transaction> {
  const now = new Date().toISOString();
  let restored: Transaction | null = null;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'transaction_restored',
    message: '恢复已删除账目',
    context: () => ({
      input: { id: snapshot.id, type: snapshot.type, amountCents: snapshot.amountCents },
      ...(restored ? { after: transactionLogSnapshot(restored) } : {}),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findTransactionById(tx, snapshot.id);
        if (existing) {
          throw new Error('账目已存在，无需恢复');
        }
        const record: Transaction = { ...snapshot, updatedAt: now };
        await insertTransactionRow(tx, record);
        step('写回账目行', { transactionId: record.id, type: record.type });
        const deltas = computeBalanceDeltas(record);
        beforeBalances = await readBalanceSnapshots(tx, deltas);
        for (const delta of deltas) {
          await applyAccountBalanceDelta(tx, delta.accountId, delta.deltaCents, now);
        }
        afterBalances = await readBalanceSnapshots(tx, deltas);
        step('恢复余额增量', { deltas });
        restored = record;
        return record;
      }),
  });
}

/**
 * 删除账目并在同一事务内回滚受影响账户余额。
 * 若删除的支出记录存在关联退款，将在同一事务内连带删除全部关联退款并合并回滚全部相关账户余额。
 */
export async function deleteTransaction(db: SqlExecutor, id: string): Promise<void> {
  const now = new Date().toISOString();
  let before: Transaction | null = null;
  let cascaded: Transaction[] = [];
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  await traceWriteOperation({
    module: 'transactions',
    event: 'transaction_deleted',
    message: '删除账目',
    level: 'warn',
    context: () => ({
      input: { id },
      ...(before ? { before: transactionLogSnapshot(before) } : {}),
      cascaded: cascaded.map(transactionLogSnapshot),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findTransactionById(tx, id);
        if (!existing) {
          throw new Error('账目不存在或已被删除');
        }
        before = existing;
        step('读取账目快照', { transactionId: id });

        // 支出连带退款；还款连带手续费及手续费的退款
        const fees = existing.type === 'repayment' ? await findRepaymentFeeRows(tx, id) : [];
        const refunds: Transaction[] = [];
        for (const parent of [existing, ...fees]) {
          if (parent.type === 'expense') {
            refunds.push(...(await findRefundRowsByOriginalId(tx, parent.id)));
          }
        }
        cascaded = [...refunds, ...fees];
        const removed = sortForDeletion([existing, ...cascaded]);
        for (const row of removed) {
          await deleteTransactionRow(tx, row.id);
        }
        step('删除流水行', { ids: removed.map((row) => row.id) });

        const netDeltas = mergeBalanceDeltas(
          removed.flatMap((row) => invertBalanceDeltas(computeBalanceDeltas(row)))
        );
        beforeBalances = await readBalanceSnapshots(tx, netDeltas);
        for (const delta of netDeltas) {
          await applyAccountBalanceDelta(tx, delta.accountId, delta.deltaCents, now);
        }
        afterBalances = await readBalanceSnapshots(tx, netDeltas);
        step('回滚余额增量', { netDeltas });

        await reconcileReimbursementsOnDeletedTransactions(
          tx,
          new Set(removed.map((row) => row.id)),
          now,
          step
        );
      }),
  });
}

/**
 * 删除账户：在同一事务内连带清除该账户全部关联记录（流水 / 退款 / 平账 / 快捷模板）与账户行，
 * 并复用余额增量规则回滚其对其他账户的影响（转账对手方 / 退款入账方）；
 * 本账户自身余额随账户行删除，无需回滚。被删支出的悬空退款一并清除。
 */
export async function deleteAccountWithTransactions(
  db: SqlExecutor,
  id: string
): Promise<{ removedTransactionCount: number }> {
  let beforeAccount: Account | null = null;
  let removed: Transaction[] = [];
  let removedTemplates: Record<string, unknown>[] = [];
  let counterpartDeltas: BalanceDelta[] = [];
  let counterpartBeforeBalances: (string | number | null)[] = [];
  let counterpartAfterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'accounts',
    event: 'account_deleted',
    message: '删除账户及关联账目',
    level: 'warn',
    context: () => ({
      input: { accountId: id },
      ...(beforeAccount ? { before: accountLogSnapshot(beforeAccount) } : {}),
      removedTransactionCount: removed.length,
      removedTransactions: removed.map(transactionLogSnapshot),
      removedTemplates,
      counterpartDeltas,
      counterpartBalances: { before: counterpartBeforeBalances, after: counterpartAfterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findAccountById(tx, id);
        if (!existing) {
          throw new Error('账户不存在');
        }
        beforeAccount = existing;
        step('读取账户快照', { accountId: id, balanceCents: existing.balanceCents });
        const activeAccounts = await findAllAccounts(tx, false);
        if (!existing.isArchived && activeAccounts.length <= 1) {
          throw new Error('至少需要保留一个可用账户');
        }
        assertSpendableAccountRemains(existing, activeAccounts);
        step('校验保留账户保护', { activeCount: activeAccounts.length });

        const now = new Date().toISOString();
        const all = await findAllTransactions(tx);
        removed = collectCascadeRemovals(
          all,
          (item) => item.accountId === id || item.toAccountId === id
        );
        step('汇总连带清除范围', { count: removed.length });
        const rawDeltas: BalanceDelta[] = [];
        for (const item of removed) {
          for (const delta of invertBalanceDeltas(computeBalanceDeltas(item))) {
            if (delta.accountId !== id) {
              rawDeltas.push(delta);
            }
          }
        }
        for (const item of sortForDeletion(removed)) {
          await deleteTransactionRow(tx, item.id);
        }
        step('删除关联流水行', { count: removed.length });
        counterpartDeltas = mergeBalanceDeltas(rawDeltas);
        counterpartBeforeBalances = await readBalanceSnapshots(tx, counterpartDeltas);
        for (const delta of counterpartDeltas) {
          await applyAccountBalanceDelta(tx, delta.accountId, delta.deltaCents, now);
        }
        counterpartAfterBalances = await readBalanceSnapshots(tx, counterpartDeltas);
        step('回滚对手方余额', { deltas: counterpartDeltas });

        removedTemplates = await tx.getAll<Record<string, unknown>>(
          'SELECT * FROM quick_templates WHERE account_id = ?',
          [id]
        );
        await tx.run('DELETE FROM quick_templates WHERE account_id = ?', [id]);
        await reconcileReimbursementsOnDeletedTransactions(
          tx,
          new Set(removed.map((row) => row.id)),
          now,
          step
        );
        await disableRecurringPlansForDeletedAccount(tx, id, now, step);
        await deleteAccountRow(tx, id);
        step('删除快捷模板与账户行', { accountId: id });
        return { removedTransactionCount: removed.length };
      }),
  });
}

/** 统计删除账户时实际会清除的流水笔数（含连带退款与手续费），与删除口径严格一致 */
export async function countAccountTransactions(db: SqlExecutor, id: string): Promise<number> {
  const all = await findAllTransactions(db);
  return collectCascadeRemovals(all, (item) => item.accountId === id || item.toAccountId === id)
    .length;
}
