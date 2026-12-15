import type { SqlExecutor } from '../../../db/types';
import { traceWriteOperation, type TraceStep } from '../../../shared/diagnostics/logger';
import { createId } from '../../../shared/id/id';
import { applyAccountBalanceDelta } from '../../accounts/repository';
import { insertTransactionRow } from '../repository';
import { computeBalanceDeltas, mergeBalanceDeltas, normalizeTransactionInput } from '../rules';
import type { BalanceDelta, CreateTransactionInput, Transaction } from '../types';
import {
  verifyTransactionReferences,
  transactionLogSnapshot,
  readBalanceSnapshots,
} from './shared';

/**
 * 批量原子记账：先全量校验所有条目，再在单一 SQLite 事务内写入全部流水并合并更新账户余额（全成功或全回滚）。
 */
export async function createTransactionsBatch(
  db: SqlExecutor,
  rawInputs: readonly CreateTransactionInput[],
  options?: { mergeInto?: TraceStep }
): Promise<Transaction[]> {
  const now = new Date().toISOString();
  let records: Transaction[] = [];
  let committed = false;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'transactions_batched',
    message: '批量记账',
    mergeInto: options?.mergeInto,
    context: () => ({
      input: rawInputs,
      count: committed ? records.length : 0,
      ...(committed ? {} : { attemptedCount: records.length }),
      after: records.map(transactionLogSnapshot),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) => {
      const result = await db.withTransaction(async (tx) => {
        if (rawInputs.length === 0) {
          throw new Error('请至少添加一笔有效账目');
        }
        const normalizedList = rawInputs.map((item) => normalizeTransactionInput(item));
        const allDeltas: BalanceDelta[] = [];

        for (const input of normalizedList) {
          await verifyTransactionReferences(tx, input);
          const record: Transaction = {
            id: createId('tx'),
            type: input.type,
            amountCents: input.amountCents,
            categoryId: input.categoryId,
            accountId: input.accountId,
            toAccountId: input.toAccountId,
            refundOfId: null,
            feeOfId: null,
            cycleStatementDate: null,
            counterparty: input.counterparty ?? '',
            adjustmentKind: null,
            adjustmentDeltaCents: null,
            balanceBeforeCents: null,
            balanceAfterCents: null,
            occurredOn: input.occurredOn,
            note: input.note ?? '',
            createdAt: now,
            updatedAt: now,
          };
          await insertTransactionRow(tx, record);
          records.push(record);
          allDeltas.push(...computeBalanceDeltas(record));
        }
        step('校验引用并写入全部流水行', { count: records.length });

        const mergedDeltas = mergeBalanceDeltas(allDeltas);
        beforeBalances = await readBalanceSnapshots(tx, mergedDeltas);
        for (const delta of mergedDeltas) {
          await applyAccountBalanceDelta(tx, delta.accountId, delta.deltaCents, now);
        }
        afterBalances = await readBalanceSnapshots(tx, mergedDeltas);
        step('合并应用余额增量', { deltas: mergedDeltas });
        return records;
      });
      committed = true;
      return result;
    },
  });
}
