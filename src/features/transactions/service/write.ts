import type { SqlExecutor } from '../../../db/types';
import { traceWriteOperation, type TraceStep } from '../../../shared/diagnostics/logger';
import { createId } from '../../../shared/id/id';
import { applyAccountBalanceDelta } from '../../accounts/repository';
import {
  findTransactionById,
  insertTransactionRow,
  sumRefundsByOriginalId,
  updateRefundsCategoryByOriginalId,
  updateTransactionRow,
} from '../repository';
import {
  computeBalanceDeltas,
  convertTransactionAmountToBase,
  invertBalanceDeltas,
  mergeBalanceDeltas,
  normalizeTransactionInput,
  resolveTransactionCurrency,
} from '../rules';
import type { CreateTransactionInput, Transaction, UpdateTransactionInput } from '../types';
import {
  verifyTransactionReferences,
  transactionLogSnapshot,
  readBalanceSnapshots,
  loadTransactionCurrencyContext,
  resolveExchangeRateToBase,
  resolveCounterAmountMinor,
} from './shared';

/**
 * 新增一笔支出、收入或转账，并在同一事务内原子更新受影响账户余额。
 */
export async function createTransaction(
  db: SqlExecutor,
  rawInput: CreateTransactionInput,
  options?: { mergeInto?: TraceStep }
): Promise<Transaction> {
  const now = new Date().toISOString();
  let created: Transaction | null = null;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'transaction_created',
    message: '新增账目',
    mergeInto: options?.mergeInto,
    context: () => ({
      input: rawInput,
      ...(created ? { after: transactionLogSnapshot(created) } : {}),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const input = normalizeTransactionInput(rawInput);
        const { sourceAccount, targetAccount } = await verifyTransactionReferences(tx, input);
        const currencyContext = await loadTransactionCurrencyContext(tx);
        const currency = resolveTransactionCurrency(sourceAccount);
        const exchangeRate = resolveExchangeRateToBase(
          currencyContext,
          currency,
          input.exchangeRate
        );
        const baseAmountMinor = convertTransactionAmountToBase(
          input.amountCents,
          currency,
          currencyContext.baseCurrency,
          exchangeRate
        );
        const toAmountMinor =
          input.type === 'transfer' && targetAccount
            ? resolveCounterAmountMinor({
                ctx: currencyContext,
                sourceCurrency: currency,
                targetCurrency: resolveTransactionCurrency(targetAccount),
                sourceAmountMinor: input.amountCents,
                sourceRateToBase: exchangeRate,
                explicit: input.toAmountMinor,
              })
            : null;
        step('校验引用', { accountId: input.accountId, toAccountId: input.toAccountId });

        const record: Transaction = {
          id: createId('tx'),
          type: input.type,
          amountCents: input.amountCents,
          currency,
          exchangeRate,
          baseAmountMinor,
          toAmountMinor,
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
        step('写入流水行', { transactionId: record.id, type: record.type, amountCents: record.amountCents });
        created = record;

        const deltas = computeBalanceDeltas(record);
        beforeBalances = await readBalanceSnapshots(tx, deltas);
        for (const delta of deltas) {
          await applyAccountBalanceDelta(tx, delta.accountId, delta.deltaCents, now);
        }
        afterBalances = await readBalanceSnapshots(tx, deltas);
        step('应用余额增量', { deltas });
        return record;
      }),
  });
}

/**
 * 编辑既有支出、收入或转账：在同一事务内回滚原余额影响并应用新增量。
 * 若原支出已存在关联退款，则禁止切换类型，并在修改分类时同步更新关联退款的归属分类。
 */
export async function updateTransaction(
  db: SqlExecutor,
  id: string,
  rawInput: UpdateTransactionInput
): Promise<Transaction> {
  const now = new Date().toISOString();
  let before: Transaction | null = null;
  let after: Transaction | null = null;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'transaction_updated',
    message: '编辑账目',
    context: () => ({
      input: { id, ...rawInput },
      ...(before ? { before: transactionLogSnapshot(before) } : {}),
      ...(after ? { after: transactionLogSnapshot(after) } : {}),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const input = normalizeTransactionInput(rawInput);
        const existing = await findTransactionById(tx, id);
        if (!existing) {
          throw new Error('账目不存在或已被删除');
        }
        before = existing;
        step('读取账目快照', { transactionId: id, type: existing.type });
        if (existing.type === 'refund') {
          throw new Error('退款记录请使用退款编辑入口修改');
        }
        if (existing.type === 'repayment') {
          throw new Error('还款记录请使用还款编辑入口修改');
        }
        if (existing.type === 'adjustment') {
          throw new Error('调账记录不支持直接编辑，如需修正请删除后重新平账');
        }

        if (existing.feeOfId && input.type !== 'expense') {
          throw new Error('还款手续费不能更改类型，请在还款记录中修改');
        }

        if (existing.type === 'expense') {
          const refundedCents = await sumRefundsByOriginalId(tx, id);
          if (refundedCents > 0 && input.type !== 'expense') {
            throw new Error('该支出存在关联退款，请先删除退款后再更改类型');
          }
        }

        const { sourceAccount, targetAccount } = await verifyTransactionReferences(tx, input, existing);
        const currencyContext = await loadTransactionCurrencyContext(tx);
        const currency = resolveTransactionCurrency(sourceAccount);
        const preservedRate =
          resolveTransactionCurrency(existing) === currency &&
          typeof existing.exchangeRate === 'number' &&
          existing.exchangeRate > 0
            ? existing.exchangeRate
            : undefined;
        const exchangeRate = resolveExchangeRateToBase(
          currencyContext,
          currency,
          input.exchangeRate ?? preservedRate
        );
        const baseAmountMinor = convertTransactionAmountToBase(
          input.amountCents,
          currency,
          currencyContext.baseCurrency,
          exchangeRate
        );
        const toAmountMinor =
          input.type === 'transfer' && targetAccount
            ? resolveCounterAmountMinor({
                ctx: currencyContext,
                sourceCurrency: currency,
                targetCurrency: resolveTransactionCurrency(targetAccount),
                sourceAmountMinor: input.amountCents,
                sourceRateToBase: exchangeRate,
                explicit: input.toAmountMinor,
              })
            : null;
        step('校验引用', { accountId: input.accountId, toAccountId: input.toAccountId });

        const updated: Transaction = {
          ...existing,
          type: input.type,
          amountCents: input.amountCents,
          currency,
          exchangeRate,
          baseAmountMinor,
          toAmountMinor,
          categoryId: input.categoryId,
          accountId: input.accountId,
          toAccountId: input.toAccountId,
          refundOfId: null,
          counterparty: input.counterparty ?? '',
          occurredOn: input.occurredOn,
          note: input.note ?? '',
          updatedAt: now,
        };

        await updateTransactionRow(tx, updated);
        step('写入流水行', { transactionId: updated.id, amountCents: updated.amountCents });
        after = updated;

        if (existing.type === 'expense' && updated.categoryId && updated.categoryId !== existing.categoryId) {
          await updateRefundsCategoryByOriginalId(tx, id, updated.categoryId, now);
          step('同步关联退款分类', { categoryId: updated.categoryId });
        }

        const oldDeltas = computeBalanceDeltas(existing);
        const newDeltas = computeBalanceDeltas(updated);
        const netDeltas = mergeBalanceDeltas([...invertBalanceDeltas(oldDeltas), ...newDeltas]);

        beforeBalances = await readBalanceSnapshots(tx, netDeltas);
        for (const delta of netDeltas) {
          await applyAccountBalanceDelta(tx, delta.accountId, delta.deltaCents, now);
        }
        afterBalances = await readBalanceSnapshots(tx, netDeltas);
        step('回滚旧增量并应用新增量', { netDeltas });
        return updated;
      }),
  });
}
