import type { SqlExecutor } from '../../../db/types';
import { traceWriteOperation } from '../../../shared/diagnostics/logger';
import { createId } from '../../../shared/id/id';
import { applyAccountBalanceDelta, findAccountById } from '../../accounts/repository';
import type { Account } from '../../accounts/types';
import {
  deleteTransactionRow,
  findRefundRowsByOriginalId,
  findRepaymentFeeRows,
  findTransactionById,
  insertTransactionRow,
  updateTransactionRow,
} from '../repository';
import {
  checkAccountTransactionRestriction,
  computeBalanceDeltas,
  convertTransactionAmountToBase,
  invertBalanceDeltas,
  mergeBalanceDeltas,
  normalizeRepaymentInput,
  normalizeUpdateRepaymentInput,
  resolveTransactionCurrency,
} from '../rules';
import type {
  BalanceDelta,
  CreateRepaymentInput,
  Transaction,
  UpdateRepaymentInput,
} from '../types';
import {
  transactionLogSnapshot,
  readBalanceSnapshots,
  assertFeeSourceAllowed,
  buildFeeRecord,
  loadTransactionCurrencyContext,
  resolveExchangeRateToBase,
  resolveCounterAmountMinor,
} from './shared';

/**
 * 为负债账户创建一笔还款记录，并在同一事务内原子减少负债欠款（余额增加）：
 * - 指定 sourceAccountId（资产账户）时，同时从该资产账户扣减等额余额；
 * - sourceAccountId 为 null 时，仅减少负债欠款，不从任何资产账户扣款，不计入收支统计。
 */
export async function createRepaymentTransaction(
  db: SqlExecutor,
  rawInput: CreateRepaymentInput
): Promise<Transaction> {
  const now = new Date().toISOString();
  let created: Transaction | null = null;
  let createdFee: Transaction | null = null;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'repayment_created',
    message: '新增还款',
    context: () => ({
      input: rawInput,
      ...(created ? { after: transactionLogSnapshot(created) } : {}),
      fee: createdFee ? transactionLogSnapshot(createdFee) : null,
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const input = normalizeRepaymentInput(rawInput);
        const currencyContext = await loadTransactionCurrencyContext(tx);
        let repaymentSourceAccount: Account | null = null;
        const liabilityAccount = await findAccountById(tx, input.liabilityAccountId);
        if (!liabilityAccount) {
          throw new Error('所选负债账户不存在');
        }
        if (liabilityAccount.kind !== 'liability') {
          throw new Error('仅负债类型账户支持还款操作');
        }
        if (liabilityAccount.isArchived) {
          throw new Error(`负债账户「${liabilityAccount.name}」已归档，请先恢复后再还款`);
        }
        const liabilityRestriction = checkAccountTransactionRestriction({
          templateType: liabilityAccount.templateType,
          accountName: liabilityAccount.name,
          txType: 'repayment',
          role: 'account',
        });
        if (liabilityRestriction) {
          throw new Error(liabilityRestriction);
        }
        step('校验负债账户', {
          accountId: input.liabilityAccountId,
          balanceCents: liabilityAccount.balanceCents,
        });

        if (input.sourceAccountId) {
          const sourceAccount = await findAccountById(tx, input.sourceAccountId);
          if (!sourceAccount) {
            throw new Error('所选付款资产账户不存在');
          }
          if (sourceAccount.kind !== 'asset') {
            throw new Error('还款资金来源仅支持选择资产账户');
          }
          if (sourceAccount.isArchived) {
            throw new Error(`付款账户「${sourceAccount.name}」已归档，无法用于还款`);
          }
          if (!sourceAccount.isSelectable) {
            throw new Error(`付款账户「${sourceAccount.name}」已设为不可选，无法用于还款`);
          }
          const sourceRestriction = checkAccountTransactionRestriction({
            templateType: sourceAccount.templateType,
            accountName: sourceAccount.name,
            txType: 'repayment',
            role: 'repaymentSource',
          });
          if (sourceRestriction) {
            throw new Error(sourceRestriction);
          }
          if ((input.feeCents ?? 0) > 0) {
            assertFeeSourceAllowed(sourceAccount);
          }
          repaymentSourceAccount = sourceAccount;
          step('校验付款账户', {
            accountId: input.sourceAccountId,
            balanceCents: sourceAccount.balanceCents,
          });
        }

        const liabilityCurrency = resolveTransactionCurrency(liabilityAccount);
        const exchangeRate = resolveExchangeRateToBase(
          currencyContext,
          liabilityCurrency,
          input.exchangeRate
        );
        const baseAmountMinor = convertTransactionAmountToBase(
          input.amountCents,
          liabilityCurrency,
          currencyContext.baseCurrency,
          exchangeRate
        );
        const toAmountMinor = repaymentSourceAccount
          ? resolveCounterAmountMinor({
              ctx: currencyContext,
              sourceCurrency: liabilityCurrency,
              targetCurrency: resolveTransactionCurrency(repaymentSourceAccount),
              sourceAmountMinor: input.amountCents,
              sourceRateToBase: exchangeRate,
              explicit: input.toAmountMinor,
            })
          : null;
        const record: Transaction = {
          id: createId('tx'),
          type: 'repayment',
          amountCents: input.amountCents,
          currency: liabilityCurrency,
          exchangeRate,
          baseAmountMinor,
          toAmountMinor,
          categoryId: null,
          accountId: input.liabilityAccountId,
          toAccountId: input.sourceAccountId,
          refundOfId: null,
          feeOfId: null,
          cycleStatementDate: input.cycleStatementDate ?? null,
          counterparty: '',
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
        step('写入还款行', { transactionId: record.id, amountCents: record.amountCents });
        created = record;

        const deltas = computeBalanceDeltas(record);
        const feeCents = input.feeCents ?? 0;
        if (feeCents > 0 && input.sourceAccountId && repaymentSourceAccount) {
          const feeRecord = await buildFeeRecord(
            tx,
            record,
            repaymentSourceAccount,
            feeCents,
            now,
            currencyContext
          );
          await insertTransactionRow(tx, feeRecord);
          createdFee = feeRecord;
          deltas.push(...computeBalanceDeltas(feeRecord));
          step('写入手续费流水', {
            transactionId: feeRecord.id,
            amountCents: feeCents,
            accountId: input.sourceAccountId,
          });
        }
        const netDeltas = mergeBalanceDeltas(deltas);
        beforeBalances = await readBalanceSnapshots(tx, netDeltas);
        for (const delta of netDeltas) {
          await applyAccountBalanceDelta(tx, delta.accountId, delta.deltaCents, now);
        }
        afterBalances = await readBalanceSnapshots(tx, netDeltas);
        step('应用余额增量', { deltas: netDeltas });
        return record;
      }),
  });
}

/**
 * 编辑既有还款记录（支持修改金额、切换资产转入 / 无账户直接还款、调整付款账户与日期备注），
 * 并在同一事务内按净差额原子重算受影响账户余额。
 */
export async function updateRepaymentTransaction(
  db: SqlExecutor,
  repaymentId: string,
  rawInput: UpdateRepaymentInput
): Promise<Transaction> {
  const now = new Date().toISOString();
  let before: Transaction | null = null;
  let after: Transaction | null = null;
  let feesBefore: Transaction[] = [];
  let feeAfter: Transaction | null = null;
  let removedFeeRefunds: Transaction[] = [];
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'repayment_updated',
    message: '编辑还款',
    context: () => ({
      input: { repaymentId, ...rawInput },
      ...(before ? { before: transactionLogSnapshot(before) } : {}),
      ...(after ? { after: transactionLogSnapshot(after) } : {}),
      fee: {
        before: feesBefore.map(transactionLogSnapshot),
        after: feeAfter ? transactionLogSnapshot(feeAfter) : null,
        removedRefunds: removedFeeRefunds.map(transactionLogSnapshot),
      },
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findTransactionById(tx, repaymentId);
        if (!existing) {
          throw new Error('还款记录不存在或已被删除');
        }
        if (existing.type !== 'repayment') {
          throw new Error('目标记录不是还款记录');
        }
        before = existing;
        step('读取还款快照', { transactionId: repaymentId, amountCents: existing.amountCents });

        const input = normalizeUpdateRepaymentInput(existing.accountId, rawInput);
        const currencyContext = await loadTransactionCurrencyContext(tx);
        let updateSourceAccount: Account | null = null;

        if (input.sourceAccountId) {
          const sourceAccount = await findAccountById(tx, input.sourceAccountId);
          if (!sourceAccount) {
            throw new Error('所选付款资产账户不存在');
          }
          if (sourceAccount.kind !== 'asset') {
            throw new Error('还款资金来源仅支持选择资产账户');
          }
          const keepingOldSource = existing.toAccountId === input.sourceAccountId;
          if (sourceAccount.isArchived && !keepingOldSource) {
            throw new Error(`付款账户「${sourceAccount.name}」已归档，无法用于还款`);
          }
          if (!sourceAccount.isSelectable && !keepingOldSource) {
            throw new Error(`付款账户「${sourceAccount.name}」已设为不可选，无法用于还款`);
          }
          if (!keepingOldSource) {
            const sourceRestriction = checkAccountTransactionRestriction({
              templateType: sourceAccount.templateType,
              accountName: sourceAccount.name,
              txType: 'repayment',
              role: 'repaymentSource',
            });
            if (sourceRestriction) {
              throw new Error(sourceRestriction);
            }
          }
          if ((input.feeCents ?? 0) > 0) {
            assertFeeSourceAllowed(sourceAccount);
          }
          updateSourceAccount = sourceAccount;
          step('校验付款账户', { accountId: input.sourceAccountId });
        }

        const liabilityCurrency = resolveTransactionCurrency(existing);
        const preservedRate =
          typeof existing.exchangeRate === 'number' && existing.exchangeRate > 0
            ? existing.exchangeRate
            : undefined;
        const exchangeRate = resolveExchangeRateToBase(
          currencyContext,
          liabilityCurrency,
          input.exchangeRate ?? preservedRate
        );
        const baseAmountMinor = convertTransactionAmountToBase(
          input.amountCents,
          liabilityCurrency,
          currencyContext.baseCurrency,
          exchangeRate
        );
        const toAmountMinor = updateSourceAccount
          ? resolveCounterAmountMinor({
              ctx: currencyContext,
              sourceCurrency: liabilityCurrency,
              targetCurrency: resolveTransactionCurrency(updateSourceAccount),
              sourceAmountMinor: input.amountCents,
              sourceRateToBase: exchangeRate,
              explicit: input.toAmountMinor,
            })
          : null;
        const updated: Transaction = {
          ...existing,
          amountCents: input.amountCents,
          currency: liabilityCurrency,
          exchangeRate,
          baseAmountMinor,
          toAmountMinor,
          toAccountId: input.sourceAccountId,
          cycleStatementDate:
            rawInput.cycleStatementDate === undefined
              ? existing.cycleStatementDate
              : (input.cycleStatementDate ?? null),
          occurredOn: input.occurredOn,
          note: input.note ?? '',
          updatedAt: now,
        };

        await updateTransactionRow(tx, updated);
        step('写入还款行', { transactionId: updated.id, amountCents: updated.amountCents });
        after = updated;

        const oldDeltas = computeBalanceDeltas(existing);
        const newDeltas = computeBalanceDeltas(updated);
        const rawDeltas: BalanceDelta[] = [...invertBalanceDeltas(oldDeltas), ...newDeltas];

        // 手续费同步：原地更新首条以保留其关联退款，多余或归零的连同退款一并清除
        feesBefore = await findRepaymentFeeRows(tx, repaymentId);
        const feeCents = input.feeCents ?? 0;
        const keptFee = feeCents > 0 && input.sourceAccountId ? feesBefore[0] : undefined;
        for (const feeRow of feesBefore) {
          if (feeRow === keptFee) {
            continue;
          }
          const refunds = await findRefundRowsByOriginalId(tx, feeRow.id);
          removedFeeRefunds.push(...refunds);
          for (const row of [...refunds, feeRow]) {
            await deleteTransactionRow(tx, row.id);
            rawDeltas.push(...invertBalanceDeltas(computeBalanceDeltas(row)));
          }
          step('清除手续费流水', { transactionId: feeRow.id, refundCount: refunds.length });
        }
        if (feeCents > 0 && input.sourceAccountId && updateSourceAccount) {
          const feeCurrency = resolveTransactionCurrency(updateSourceAccount);
          const feeExchangeRate = resolveExchangeRateToBase(currencyContext, feeCurrency);
          const feeBaseAmountMinor = convertTransactionAmountToBase(
            feeCents,
            feeCurrency,
            currencyContext.baseCurrency,
            feeExchangeRate
          );
          if (keptFee) {
            feeAfter = {
              ...keptFee,
              amountCents: feeCents,
              currency: feeCurrency,
              exchangeRate: feeExchangeRate,
              baseAmountMinor: feeBaseAmountMinor,
              toAmountMinor: null,
              accountId: input.sourceAccountId,
              occurredOn: input.occurredOn,
              updatedAt: now,
            };
            await updateTransactionRow(tx, feeAfter);
            rawDeltas.push(...invertBalanceDeltas(computeBalanceDeltas(keptFee)));
          } else {
            feeAfter = await buildFeeRecord(
              tx,
              updated,
              updateSourceAccount,
              feeCents,
              now,
              currencyContext
            );
            await insertTransactionRow(tx, feeAfter);
          }
          rawDeltas.push(...computeBalanceDeltas(feeAfter));
          step('写入手续费流水', { transactionId: feeAfter.id, amountCents: feeCents });
        }

        const netDeltas = mergeBalanceDeltas(rawDeltas);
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
