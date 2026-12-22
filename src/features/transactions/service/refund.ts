import type { SqlExecutor } from '../../../db/types';
import { traceWriteOperation, type TraceStep } from '../../../shared/diagnostics/logger';
import { createId } from '../../../shared/id/id';
import { applyAccountBalanceDelta, findAccountById } from '../../accounts/repository';
import {
  findTransactionById,
  insertTransactionRow,
  sumRefundsByOriginalId,
  updateTransactionRow,
} from '../repository';
import {
  checkAccountTransactionRestriction,
  computeBalanceDeltas,
  convertTransactionAmountToBase,
  invertBalanceDeltas,
  mergeBalanceDeltas,
  normalizeRefundInput,
  resolveTransactionCurrency,
} from '../rules';
import type { CreateRefundInput, Transaction, UpdateRefundInput } from '../types';
import {
  transactionLogSnapshot,
  readBalanceSnapshots,
  loadTransactionCurrencyContext,
  resolveExchangeRateToBase,
} from './shared';

/**
 * 为一笔支出记录创建关联退款（支持全额、部分、多次及含运费/补偿金的超额退款，只需金额 > 0），
 * 并在同一事务内将退款金额增加至指定入账账户。
 */
export async function createRefundTransaction(
  db: SqlExecutor,
  rawInput: CreateRefundInput,
  options?: { mergeInto?: TraceStep }
): Promise<Transaction> {
  const now = new Date().toISOString();
  let originalSnapshot: Record<string, unknown> | null = null;
  let refundedBeforeCents = 0;
  let created: Transaction | null = null;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'refund_created',
    message: '新增退款',
    mergeInto: options?.mergeInto,
    context: () => ({
      input: rawInput,
      original: originalSnapshot,
      refundedCents: {
        before: refundedBeforeCents,
        after: refundedBeforeCents + (created?.amountCents ?? 0),
      },
      ...(created ? { after: transactionLogSnapshot(created) } : {}),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const normalized = normalizeRefundInput(rawInput);
        const original = await findTransactionById(tx, rawInput.originalTransactionId);
        if (!original) {
          throw new Error('原支出记录不存在或已被删除');
        }
        if (original.type !== 'expense' || !original.categoryId) {
          throw new Error('仅支出记录支持退款');
        }
        originalSnapshot = transactionLogSnapshot(original);
        refundedBeforeCents = await sumRefundsByOriginalId(tx, original.id);
        step('读取原支出快照', { refundOfId: original.id, refundedBeforeCents });

        const targetAccount = await findAccountById(tx, normalized.accountId);
        if (!targetAccount) {
          throw new Error('所选退款账户不存在');
        }
        if (targetAccount.isArchived) {
          throw new Error(`账户「${targetAccount.name}」已归档，无法作为退款入账账户`);
        }
        if (!targetAccount.isSelectable) {
          throw new Error(`账户「${targetAccount.name}」已设为不可选，无法作为退款入账账户`);
        }
        step('校验入账账户', { accountId: normalized.accountId });
        const refundRestriction = checkAccountTransactionRestriction({
          templateType: targetAccount.templateType,
          accountName: targetAccount.name,
          txType: 'refund',
          role: 'account',
        });
        if (refundRestriction) {
          throw new Error(refundRestriction);
        }
        const originalCurrency = resolveTransactionCurrency(original);
        const targetCurrency = resolveTransactionCurrency(targetAccount);
        if (targetCurrency !== originalCurrency) {
          throw new Error('退款入账账户必须与原支出账户使用相同货币');
        }
        const currencyContext = await loadTransactionCurrencyContext(tx);
        const exchangeRate = resolveExchangeRateToBase(
          currencyContext,
          targetCurrency,
          normalized.exchangeRate
        );
        const baseAmountMinor = convertTransactionAmountToBase(
          normalized.amountCents,
          targetCurrency,
          currencyContext.baseCurrency,
          exchangeRate
        );

        const record: Transaction = {
          id: createId('tx'),
          type: 'refund',
          amountCents: normalized.amountCents,
          currency: targetCurrency,
          exchangeRate,
          baseAmountMinor,
          toAmountMinor: null,
          categoryId: original.categoryId,
          accountId: normalized.accountId,
          toAccountId: null,
          refundOfId: original.id,
          feeOfId: null,
          cycleStatementDate: null,
          counterparty: '',
          adjustmentKind: null,
          adjustmentDeltaCents: null,
          balanceBeforeCents: null,
          balanceAfterCents: null,
          occurredOn: normalized.occurredOn,
          note: normalized.note ?? '',
          createdAt: now,
          updatedAt: now,
        };

        await insertTransactionRow(tx, record);
        step('写入退款行', { transactionId: record.id, amountCents: record.amountCents });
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
 * 编辑既有退款记录（金额、退回账户、日期、备注），并在同一事务内重算账户余额（不设金额上限）。
 */
export async function updateRefundTransaction(
  db: SqlExecutor,
  refundId: string,
  rawInput: UpdateRefundInput
): Promise<Transaction> {
  const now = new Date().toISOString();
  let before: Transaction | null = null;
  let after: Transaction | null = null;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'refund_updated',
    message: '编辑退款',
    context: () => ({
      input: { refundId, ...rawInput },
      ...(before ? { before: transactionLogSnapshot(before) } : {}),
      ...(after ? { after: transactionLogSnapshot(after) } : {}),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const normalized = normalizeRefundInput(rawInput);
        const existing = await findTransactionById(tx, refundId);
        if (!existing) {
          throw new Error('退款记录不存在或已被删除');
        }
        if (existing.type !== 'refund' || !existing.refundOfId) {
          throw new Error('目标记录不是退款记录');
        }
        before = existing;
        step('读取退款快照', { transactionId: refundId, amountCents: existing.amountCents });

        const original = await findTransactionById(tx, existing.refundOfId);
        if (!original) {
          throw new Error('原支出记录不存在');
        }

        const targetAccount = await findAccountById(tx, normalized.accountId);
        if (!targetAccount) {
          throw new Error('所选退款账户不存在');
        }
        if (targetAccount.isArchived && normalized.accountId !== existing.accountId) {
          throw new Error(`账户「${targetAccount.name}」已归档，无法作为退款入账账户`);
        }
        if (!targetAccount.isSelectable && normalized.accountId !== existing.accountId) {
          throw new Error(`账户「${targetAccount.name}」已设为不可选，无法作为退款入账账户`);
        }
        step('校验入账账户', { accountId: normalized.accountId });
        if (normalized.accountId !== existing.accountId) {
          const refundRestriction = checkAccountTransactionRestriction({
            templateType: targetAccount.templateType,
            accountName: targetAccount.name,
            txType: 'refund',
            role: 'account',
          });
          if (refundRestriction) {
            throw new Error(refundRestriction);
          }
        }

        const originalCurrency = resolveTransactionCurrency(original);
        const targetCurrency = resolveTransactionCurrency(targetAccount);
        if (targetCurrency !== originalCurrency) {
          throw new Error('退款入账账户必须与原支出账户使用相同货币');
        }
        const currencyContext = await loadTransactionCurrencyContext(tx);
        const preservedRate =
          resolveTransactionCurrency(existing) === targetCurrency &&
          typeof existing.exchangeRate === 'number' &&
          existing.exchangeRate > 0
            ? existing.exchangeRate
            : undefined;
        const exchangeRate = resolveExchangeRateToBase(
          currencyContext,
          targetCurrency,
          normalized.exchangeRate ?? preservedRate
        );
        const baseAmountMinor = convertTransactionAmountToBase(
          normalized.amountCents,
          targetCurrency,
          currencyContext.baseCurrency,
          exchangeRate
        );
        const updated: Transaction = {
          ...existing,
          amountCents: normalized.amountCents,
          currency: targetCurrency,
          exchangeRate,
          baseAmountMinor,
          toAmountMinor: null,
          accountId: normalized.accountId,
          occurredOn: normalized.occurredOn,
          note: normalized.note ?? '',
          updatedAt: now,
        };

        await updateTransactionRow(tx, updated);
        step('写入退款行', { transactionId: updated.id, amountCents: updated.amountCents });
        after = updated;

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
