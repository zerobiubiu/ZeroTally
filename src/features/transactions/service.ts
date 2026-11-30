import type { SqlExecutor } from '../../db/types';
import { traceWriteOperation } from '../../shared/diagnostics/logger';
import { getMonthDateRange, getTodayIsoDate, getYearDateRange } from '../../shared/date/date';
import { createId } from '../../shared/id/id';
import { formatCentsPlain } from '../../shared/money/money';
import {
  applyAccountBalanceDelta,
  deleteAccountRow,
  findAccountById,
  findAllAccounts,
  setAccountBalanceExact,
} from '../accounts/repository';
import { validateAccountBalanceCents } from '../accounts/rules';
import type { Account } from '../accounts/types';
import { findCategories, findCategoryById } from '../categories/repository';
import {
  deleteRefundsByOriginalId,
  deleteTransactionRow,
  findAllTransactions,
  findCategoryAccountMemory,
  findRefundDetailsByOriginalId,
  findRefundRowsByOriginalId,
  findRepaymentFeeRows,
  findTransactionById,
  findTransactionDetailById,
  findTransactionsByAccountId,
  findTransactionsByDateRange,
  findTransactionsPageByAccountId,
  findTransactionsPageByDateRange,
  insertTransactionRow,
  searchTransactionsPage,
  summarizeTransactionsByDateRange,
  sumRefundsByOriginalId,
  updateRefundsCategoryByOriginalId,
  updateTransactionRow,
} from './repository';
import {
  buildRepaymentFeeNote,
  checkAccountTransactionRestriction,
  computeBalanceDeltas,
  computeMonthlySummary,
  groupTransactionsByDay,
  invertBalanceDeltas,
  isRepaymentFeeNote,
  mergeBalanceDeltas,
  normalizeRefundInput,
  normalizeRepaymentInput,
  normalizeTransactionInput,
  normalizeUpdateRepaymentInput,
} from './rules';
import type {
  AccountTransactionsPage,
  BalanceDelta,
  CategoryAccountMemory,
  CreateRefundInput,
  CreateRepaymentInput,
  CreateTransactionInput,
  LedgerPeriodMode,
  MonthlyLedger,
  PeriodLedger,
  PeriodLedgerPage,
  Transaction,
  TransactionListItem,
  TransactionSearchFilter,
  TransactionSearchPage,
  UpdateRefundInput,
  UpdateRepaymentInput,
  UpdateTransactionInput,
} from './types';

async function verifyTransactionReferences(
  tx: SqlExecutor,
  input: CreateTransactionInput,
  existing?: Transaction
): Promise<void> {
  const sourceAccount = await findAccountById(tx, input.accountId);
  if (!sourceAccount) {
    throw new Error('所选账户不存在');
  }
  const keepingOldSource = existing && existing.accountId === input.accountId;
  if (sourceAccount.isArchived && !keepingOldSource) {
    throw new Error(`账户「${sourceAccount.name}」已归档，无法用于新账目`);
  }
  if (!sourceAccount.isSelectable && !keepingOldSource) {
    throw new Error(`账户「${sourceAccount.name}」已设为不可选，无法用于新账目`);
  }
  const sourceRestriction = checkAccountTransactionRestriction({
    templateType: sourceAccount.templateType,
    accountName: sourceAccount.name,
    txType: input.type,
    role: 'account',
  });
  if (sourceRestriction) {
    throw new Error(sourceRestriction);
  }

  if (input.type === 'transfer') {
    const targetAccount = await findAccountById(tx, input.toAccountId!);
    if (!targetAccount) {
      throw new Error('所选转入账户不存在');
    }
    const keepingOldTarget = existing && existing.toAccountId === input.toAccountId;
    if (targetAccount.isArchived && !keepingOldTarget) {
      throw new Error(`转入账户「${targetAccount.name}」已归档，无法转入`);
    }
    if (!targetAccount.isSelectable && !keepingOldTarget) {
      throw new Error(`转入账户「${targetAccount.name}」已设为不可选，无法转入`);
    }
    const targetRestriction = checkAccountTransactionRestriction({
      templateType: targetAccount.templateType,
      accountName: targetAccount.name,
      txType: 'transfer',
      role: 'transferTarget',
    });
    if (targetRestriction) {
      throw new Error(targetRestriction);
    }
    return;
  }

  const category = await findCategoryById(tx, input.categoryId!);
  if (!category) {
    throw new Error('所选分类不存在');
  }
  if (category.type !== input.type) {
    throw new Error('分类类型与当前记账类型不匹配');
  }
  const keepingOldCategory = existing && existing.categoryId === input.categoryId;
  if (category.isArchived && !keepingOldCategory) {
    throw new Error(`分类「${category.name}」已停用，请改选其他分类`);
  }
}

/** 诊断快照：账目写操作前后状态（单事件聚合日志的 before / after，金额与标识可记，备注不入日志） */
function transactionLogSnapshot(record: Transaction): Record<string, unknown> {
  return {
    id: record.id,
    type: record.type,
    amountCents: record.amountCents,
    categoryId: record.categoryId,
    accountId: record.accountId,
    toAccountId: record.toAccountId,
    refundOfId: record.refundOfId,
    occurredOn: record.occurredOn,
  };
}

/**
 * 事务内读取受影响账户余额快照（按增量顺序，供 before / after 成对入日志）。
 * 返回扁平原始值数组 [accountId, balanceCents, accountId, balanceCents, ...]：
 * 诊断脱敏深度上限为 3，嵌套对象数组会被截断，扁平数组保证余额完整可读。
 */
async function readBalanceSnapshots(
  tx: SqlExecutor,
  deltas: readonly BalanceDelta[]
): Promise<(string | number | null)[]> {
  const snapshots: (string | number | null)[] = [];
  for (const delta of deltas) {
    const account = await findAccountById(tx, delta.accountId);
    snapshots.push(delta.accountId, account?.balanceCents ?? null);
  }
  return snapshots;
}

/** 手续费流水归属分类：优先「其他支出」，缺省回落任意可用支出一级分类（与平账记录同口径） */
async function resolveFeeCategoryId(tx: SqlExecutor): Promise<string | null> {
  const categories = await findCategories(tx, { type: 'expense' });
  return (
    categories.find((c) => c.id === 'cat_exp_other')?.id ??
    categories.find((c) => c.parentId === null)?.id ??
    null
  );
}

/**
 * 新增一笔支出、收入或转账，并在同一事务内原子更新受影响账户余额。
 */
export async function createTransaction(
  db: SqlExecutor,
  rawInput: CreateTransactionInput
): Promise<Transaction> {
  const input = normalizeTransactionInput(rawInput);
  const now = new Date().toISOString();
  let created: Transaction | null = null;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'transaction_created',
    message: '新增账目',
    context: () => ({
      ...(created ? { after: transactionLogSnapshot(created) } : {}),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        await verifyTransactionReferences(tx, input);
        step('校验引用', { accountId: input.accountId, toAccountId: input.toAccountId });

        const record: Transaction = {
          id: createId('tx'),
          type: input.type,
          amountCents: input.amountCents,
          categoryId: input.categoryId,
          accountId: input.accountId,
          toAccountId: input.toAccountId,
          refundOfId: null,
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
 * 若原支出已存在关联退款，则禁止切换类型、禁止将金额改小至已退总额以下，并同步更新关联退款的归属分类。
 */
export async function updateTransaction(
  db: SqlExecutor,
  id: string,
  rawInput: UpdateTransactionInput
): Promise<Transaction> {
  const input = normalizeTransactionInput(rawInput);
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
      ...(before ? { before: transactionLogSnapshot(before) } : {}),
      ...(after ? { after: transactionLogSnapshot(after) } : {}),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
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

        if (existing.type === 'expense') {
          const refundedCents = await sumRefundsByOriginalId(tx, id);
          if (refundedCents > 0 && input.type !== 'expense') {
            throw new Error('该支出存在关联退款，请先删除退款后再更改类型');
          }
        }

        await verifyTransactionReferences(tx, input, existing);
        step('校验引用', { accountId: input.accountId, toAccountId: input.toAccountId });

        const updated: Transaction = {
          ...existing,
          type: input.type,
          amountCents: input.amountCents,
          categoryId: input.categoryId,
          accountId: input.accountId,
          toAccountId: input.toAccountId,
          refundOfId: null,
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

/**
 * 为一笔支出记录创建关联退款（支持全额、部分、多次及含运费/补偿金的超额退款，只需金额 > 0），
 * 并在同一事务内将退款金额增加至指定入账账户。
 */
export async function createRefundTransaction(
  db: SqlExecutor,
  rawInput: CreateRefundInput
): Promise<Transaction> {
  const normalized = normalizeRefundInput(rawInput);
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
    context: () => ({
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

        const record: Transaction = {
          id: createId('tx'),
          type: 'refund',
          amountCents: normalized.amountCents,
          categoryId: original.categoryId,
          accountId: normalized.accountId,
          toAccountId: null,
          refundOfId: original.id,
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
  const normalized = normalizeRefundInput(rawInput);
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
      ...(before ? { before: transactionLogSnapshot(before) } : {}),
      ...(after ? { after: transactionLogSnapshot(after) } : {}),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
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

        const updated: Transaction = {
          ...existing,
          amountCents: normalized.amountCents,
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

/**
 * 为负债账户创建一笔还款记录，并在同一事务内原子减少负债欠款（余额增加）：
 * - 指定 sourceAccountId（资产账户）时，同时从该资产账户扣减等额余额；
 * - sourceAccountId 为 null 时，仅减少负债欠款，不从任何资产账户扣款，不计入收支统计。
 */
export async function createRepaymentTransaction(
  db: SqlExecutor,
  rawInput: CreateRepaymentInput
): Promise<Transaction> {
  const input = normalizeRepaymentInput(rawInput);
  const now = new Date().toISOString();
  let created: Transaction | null = null;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'repayment_created',
    message: '新增还款',
    context: () => ({
      ...(created ? { after: transactionLogSnapshot(created) } : {}),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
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
          step('校验付款账户', {
            accountId: input.sourceAccountId,
            balanceCents: sourceAccount.balanceCents,
          });
        }

        const record: Transaction = {
          id: createId('tx'),
          type: 'repayment',
          amountCents: input.amountCents,
          categoryId: null,
          accountId: input.liabilityAccountId,
          toAccountId: input.sourceAccountId,
          refundOfId: null,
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
        if (feeCents > 0 && input.sourceAccountId) {
          const feeRecord: Transaction = {
            id: createId('tx'),
            type: 'expense',
            amountCents: feeCents,
            categoryId: await resolveFeeCategoryId(tx),
            accountId: input.sourceAccountId,
            toAccountId: null,
            refundOfId: null,
            occurredOn: input.occurredOn,
            note: buildRepaymentFeeNote(feeCents, record.id),
            createdAt: now,
            updatedAt: now,
          };
          await insertTransactionRow(tx, feeRecord);
          deltas.push(...computeBalanceDeltas(feeRecord));
          step('写入手续费流水', {
            transactionId: feeRecord.id,
            amountCents: feeCents,
            accountId: input.sourceAccountId,
          });
        }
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
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'repayment_updated',
    message: '编辑还款',
    context: () => ({
      ...(before ? { before: transactionLogSnapshot(before) } : {}),
      ...(after ? { after: transactionLogSnapshot(after) } : {}),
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
          step('校验付款账户', { accountId: input.sourceAccountId });
        }

        const updated: Transaction = {
          ...existing,
          amountCents: input.amountCents,
          toAccountId: input.sourceAccountId,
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

        // 手续费同步：先冲抵旧付款账户上的关联手续费流水，再按新金额/新账户重建
        if (existing.toAccountId) {
          const oldFeeRows = await findRepaymentFeeRows(tx, repaymentId, existing.toAccountId);
          for (const feeRow of oldFeeRows) {
            await deleteTransactionRow(tx, feeRow.id);
            rawDeltas.push(...invertBalanceDeltas(computeBalanceDeltas(feeRow)));
          }
          if (oldFeeRows.length > 0) {
            step('冲抵旧手续费流水', {
              count: oldFeeRows.length,
              ids: oldFeeRows.map((row) => row.id),
            });
          }
        }
        const feeCents = input.feeCents ?? 0;
        if (feeCents > 0 && input.sourceAccountId) {
          const feeRecord: Transaction = {
            id: createId('tx'),
            type: 'expense',
            amountCents: feeCents,
            categoryId: await resolveFeeCategoryId(tx),
            accountId: input.sourceAccountId,
            toAccountId: null,
            refundOfId: null,
            occurredOn: input.occurredOn,
            note: buildRepaymentFeeNote(feeCents, repaymentId),
            createdAt: now,
            updatedAt: now,
          };
          await insertTransactionRow(tx, feeRecord);
          rawDeltas.push(...computeBalanceDeltas(feeRecord));
          step('重建手续费流水', {
            transactionId: feeRecord.id,
            amountCents: feeCents,
            accountId: input.sourceAccountId,
          });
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

/**
 * 删除账目并在同一事务内回滚受影响账户余额。
 * 若删除的支出记录存在关联退款，将在同一事务内连带删除全部关联退款并合并回滚全部相关账户余额。
 */
export async function deleteTransaction(db: SqlExecutor, id: string): Promise<void> {
  const now = new Date().toISOString();
  let before: Transaction | null = null;
  let cascadedRefunds: Transaction[] = [];
  let cascadedFees: Transaction[] = [];
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  await traceWriteOperation({
    module: 'transactions',
    event: 'transaction_deleted',
    message: '删除账目',
    level: 'warn',
    context: () => ({
      ...(before ? { before: transactionLogSnapshot(before) } : {}),
      cascadedRefundCount: cascadedRefunds.length,
      cascadedRefundIds: cascadedRefunds.map((refund) => refund.id),
      cascadedFeeCount: cascadedFees.length,
      cascadedFeeIds: cascadedFees.map((feeRow) => feeRow.id),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findTransactionById(tx, id);
        if (!existing) {
          throw new Error('账目不存在或已被删除');
        }
        before = existing;
        step('读取账目快照', { transactionId: id, type: existing.type, amountCents: existing.amountCents });

        const linkedRefunds =
          existing.type === 'expense' ? await findRefundRowsByOriginalId(tx, id) : [];
        cascadedRefunds = linkedRefunds;

        // 还款记录连带清除其关联手续费流水（备注前缀 + 还款 ID 精确匹配）
        const linkedFees =
          existing.type === 'repayment' && existing.toAccountId
            ? await findRepaymentFeeRows(tx, id, existing.toAccountId)
            : [];
        cascadedFees = linkedFees;
        for (const feeRow of linkedFees) {
          await deleteTransactionRow(tx, feeRow.id);
        }
        if (linkedFees.length > 0) {
          step('连带删除手续费流水', { count: linkedFees.length });
        }

        if (linkedRefunds.length > 0) {
          await deleteRefundsByOriginalId(tx, id);
          step('连带删除关联退款', { count: linkedRefunds.length });
        }
        await deleteTransactionRow(tx, id);
        step('删除流水行', { transactionId: id });

        const rawDeltas: BalanceDelta[] = [...invertBalanceDeltas(computeBalanceDeltas(existing))];
        for (const refund of linkedRefunds) {
          rawDeltas.push(...invertBalanceDeltas(computeBalanceDeltas(refund)));
        }
        for (const feeRow of linkedFees) {
          rawDeltas.push(...invertBalanceDeltas(computeBalanceDeltas(feeRow)));
        }
        const netDeltas = mergeBalanceDeltas(rawDeltas);

        beforeBalances = await readBalanceSnapshots(tx, netDeltas);
        for (const delta of netDeltas) {
          await applyAccountBalanceDelta(tx, delta.accountId, delta.deltaCents, now);
        }
        afterBalances = await readBalanceSnapshots(tx, netDeltas);
        step('回滚余额增量', { netDeltas });
      }),
  });
}

export interface SettleAccountBalanceOptions {
  /** 是否生成一笔平账收支记录（默认不生成，仅修改余额） */
  generateRecord?: boolean;
  /** 生成记录时的归属分类；缺省自动落到「其他收入 / 其他支出」 */
  categoryId?: string;
}

/**
 * 平账：将账户净余额直接修改为目标值并返回差额；
 * 可选在同一事务内生成一笔收入 / 支出平账记录（备注「平账(旧 ~ 新)」），保证余额与流水自洽。
 */
export async function settleAccountBalance(
  db: SqlExecutor,
  id: string,
  targetBalanceCents: number,
  options?: SettleAccountBalanceOptions
): Promise<{ account: Account; deltaCents: number; record: Transaction | null }> {
  const validated = validateAccountBalanceCents(targetBalanceCents);
  let beforeBalanceCents: number | null = null;
  let afterBalanceCents: number | null = null;
  let deltaCents = 0;
  let generatedRecord: Transaction | null = null;

  return traceWriteOperation({
    module: 'transactions',
    event: 'balance_settled',
    message: '平账账户余额',
    context: () => ({
      before: { accountId: id, balanceCents: beforeBalanceCents },
      after: { accountId: id, balanceCents: afterBalanceCents },
      deltaCents,
      generatedRecord: generatedRecord
        ? { id: generatedRecord.id, type: generatedRecord.type, amountCents: generatedRecord.amountCents }
        : null,
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findAccountById(tx, id);
        if (!existing) {
          throw new Error('账户不存在');
        }
        if (existing.isArchived) {
          throw new Error('已归档账户不可平账，请先恢复归档');
        }
        beforeBalanceCents = existing.balanceCents;
        deltaCents = validated - existing.balanceCents;
        step('读取账户快照', { accountId: id, balanceCents: existing.balanceCents, deltaCents });
        const now = new Date().toISOString();

        let record: Transaction | null = null;
        if (options?.generateRecord && deltaCents !== 0) {
          const type = deltaCents > 0 ? 'income' : 'expense';
          let categoryId = options.categoryId ?? null;
          if (categoryId) {
            const category = await findCategoryById(tx, categoryId);
            if (!category || category.isArchived || category.type !== type) {
              throw new Error('所选平账分类不可用');
            }
          } else {
            const fallbackId = type === 'income' ? 'cat_inc_other' : 'cat_exp_other';
            const categories = await findCategories(tx, { type });
            categoryId =
              categories.find((c) => c.id === fallbackId)?.id ??
              categories.find((c) => c.parentId === null)?.id ??
              null;
            if (!categoryId) {
              throw new Error('缺少可用的收入 / 支出分类，无法生成平账记录');
            }
          }

          record = {
            id: createId('tx'),
            type,
            amountCents: Math.abs(deltaCents),
            categoryId,
            accountId: id,
            toAccountId: null,
            refundOfId: null,
            occurredOn: getTodayIsoDate(),
            note: `平账(${formatCentsPlain(existing.balanceCents)} ~ ${formatCentsPlain(validated)})`,
            createdAt: now,
            updatedAt: now,
          };
          await insertTransactionRow(tx, record);
          step('生成平账记录', {
            transactionId: record.id,
            type: record.type,
            amountCents: record.amountCents,
            categoryId,
          });
        }
        generatedRecord = record;

        await setAccountBalanceExact(tx, id, validated, now);
        step('写入目标余额', { targetBalanceCents: validated });
        const updated = await findAccountById(tx, id);
        if (!updated) {
          throw new Error('平账后读取账户失败');
        }
        afterBalanceCents = updated.balanceCents;
        return { account: updated, deltaCents, record };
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
  let counterpartDeltas: BalanceDelta[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'account_deleted',
    message: '删除账户及关联账目',
    level: 'warn',
    context: () => ({
      ...(beforeAccount
        ? {
            before: {
              id: beforeAccount.id,
              name: beforeAccount.name,
              category: beforeAccount.category,
              balanceCents: beforeAccount.balanceCents,
              isArchived: beforeAccount.isArchived,
            },
          }
        : {}),
      removedTransactionCount: removed.length,
      removedIds: removed.map((item) => item.id),
      counterpartDeltas,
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
        // 删除最后一个可选账户同样会让记一笔无账户可用
        if (!existing.isArchived && existing.isSelectable) {
          const remainingSelectable = activeAccounts.filter(
            (acc) => acc.id !== id && acc.isSelectable
          );
          if (remainingSelectable.length === 0) {
            throw new Error('至少需要保留一个可选账户');
          }
        }
        step('校验保留账户保护', { activeCount: activeAccounts.length });

        const now = new Date().toISOString();
        const all = await findAllTransactions(tx);
        const related = all.filter((item) => item.accountId === id || item.toAccountId === id);
        const removedIds = new Set(related.map((item) => item.id));

        // 原支出被连带删除后，其退款若入账到其他账户则成为悬空记录，一并清除并回滚
        const orphanRefunds = all.filter(
          (item) =>
            item.type === 'refund' &&
            item.refundOfId !== null &&
            removedIds.has(item.refundOfId) &&
            !removedIds.has(item.id)
        );
        // 被删还款若付款账户在本账户之外，其手续费流水挂在外部账户上，一并清除并回滚
        const orphanFees = all.filter(
          (item) =>
            item.type === 'expense' &&
            item.accountId !== id &&
            !removedIds.has(item.id) &&
            related.some(
              (rel) => rel.type === 'repayment' && isRepaymentFeeNote(item.note, rel.id)
            )
        );
        removed = [...related, ...orphanRefunds, ...orphanFees];
        step('汇总连带清除范围', {
          relatedCount: related.length,
          orphanRefundCount: orphanRefunds.length,
          orphanFeeCount: orphanFees.length,
        });
        const rawDeltas: BalanceDelta[] = [];
        for (const item of removed) {
          for (const delta of invertBalanceDeltas(computeBalanceDeltas(item))) {
            if (delta.accountId !== id) {
              rawDeltas.push(delta);
            }
          }
        }
        // 先删退款再删原支出，满足 refund_of_id 自引用外键
        for (const item of removed.filter((t) => t.type === 'refund')) {
          await deleteTransactionRow(tx, item.id);
        }
        for (const item of removed.filter((t) => t.type !== 'refund')) {
          await deleteTransactionRow(tx, item.id);
        }
        step('删除关联流水行', { count: removed.length });
        counterpartDeltas = mergeBalanceDeltas(rawDeltas);
        for (const delta of counterpartDeltas) {
          await applyAccountBalanceDelta(tx, delta.accountId, delta.deltaCents, now);
        }
        step('回滚对手方余额', { deltas: counterpartDeltas });

        await tx.run('DELETE FROM quick_templates WHERE account_id = ?', [id]);
        await deleteAccountRow(tx, id);
        step('删除快捷模板与账户行', { accountId: id });
        return { removedTransactionCount: removed.length };
      }),
  });
}

/** 统计账户关联流水笔数（含转账对手方、跨账户悬空退款与外部账户上的关联手续费），与删除实际清除笔数严格一致 */
export async function countAccountTransactions(db: SqlExecutor, id: string): Promise<number> {
  const all = await findAllTransactions(db);
  const related = all.filter((item) => item.accountId === id || item.toAccountId === id);
  const removedIds = new Set(related.map((item) => item.id));
  const orphanRefunds = all.filter(
    (item) =>
      item.type === 'refund' &&
      item.refundOfId !== null &&
      removedIds.has(item.refundOfId) &&
      !removedIds.has(item.id)
  );
  const orphanFees = all.filter(
    (item) =>
      item.type === 'expense' &&
      item.accountId !== id &&
      !removedIds.has(item.id) &&
      related.some((rel) => rel.type === 'repayment' && isRepaymentFeeNote(item.note, rel.id))
  );
  return related.length + orphanRefunds.length + orphanFees.length;
}

export async function getTransactionById(
  db: SqlExecutor,
  id: string
): Promise<TransactionListItem | null> {
  return findTransactionDetailById(db, id);
}

export async function listTransactionRefunds(
  db: SqlExecutor,
  originalTransactionId: string
): Promise<TransactionListItem[]> {
  return findRefundDetailsByOriginalId(db, originalTransactionId);
}

/**
 * 获取指定月份（YYYY-MM）的账单汇总与按日分组流水。
 */
export async function getMonthlyLedger(
  db: SqlExecutor,
  monthKey: string
): Promise<MonthlyLedger> {
  const { start, end } = getMonthDateRange(monthKey);
  const items = await findTransactionsByDateRange(db, start, end);
  return {
    monthKey,
    summary: computeMonthlySummary(items),
    sections: groupTransactionsByDay(items),
  };
}

/**
 * 获取指定年份（如 2026）的全年账单汇总与按日分组流水。
 */
export async function getYearlyLedger(db: SqlExecutor, year: number): Promise<PeriodLedger> {
  const { start, end } = getYearDateRange(year);
  const items = await findTransactionsByDateRange(db, start, end);
  return {
    mode: 'year',
    periodKey: String(year),
    summary: computeMonthlySummary(items),
    sections: groupTransactionsByDay(items),
  };
}

/**
 * 获取全部历史时间的账单汇总与按日分组流水。
 */
export async function getAllLedger(db: SqlExecutor): Promise<PeriodLedger> {
  const items = await findAllTransactions(db);
  return {
    mode: 'all',
    periodKey: 'all',
    summary: computeMonthlySummary(items),
    sections: groupTransactionsByDay(items),
  };
}

/**
 * 查询单个账户关联的最近流水（包括作为支出/收入/退款账户以及转账转出/转入账户）。
 */
export async function listAccountTransactions(
  db: SqlExecutor,
  accountId: string,
  limit = 100
): Promise<TransactionListItem[]> {
  return findTransactionsByAccountId(db, accountId, limit);
}

/**
 * 按周期（按月 / 按年 / 全部）分页读取明细流水，并在 SQL 层直接聚合精确周期汇总，
 * 供明细首页在滑动至 90% 位置时按需增量加载。
 */
export async function getPeriodLedgerPage(
  db: SqlExecutor,
  params: {
    mode: LedgerPeriodMode;
    monthKey: string;
    year: number;
    limit?: number;
    offset?: number;
  }
): Promise<PeriodLedgerPage> {
  const limit = params.limit ?? 40;
  const offset = params.offset ?? 0;

  let startIso: string | null = null;
  let endIso: string | null = null;
  let periodKey = 'all';

  if (params.mode === 'month') {
    const range = getMonthDateRange(params.monthKey);
    startIso = range.start;
    endIso = range.end;
    periodKey = params.monthKey;
  } else if (params.mode === 'year') {
    const range = getYearDateRange(params.year);
    startIso = range.start;
    endIso = range.end;
    periodKey = String(params.year);
  }

  const [summary, page] = await Promise.all([
    summarizeTransactionsByDateRange(db, startIso, endIso),
    findTransactionsPageByDateRange(db, { startIso, endIso, limit, offset }),
  ]);

  return {
    mode: params.mode,
    periodKey,
    summary,
    items: page.items,
    hasMore: page.hasMore,
  };
}

/**
 * 分页查询单个账户关联流水（无 1000 笔硬截断限制），供账户详情页 90% 触底懒加载使用。
 */
export async function listAccountTransactionsPage(
  db: SqlExecutor,
  accountId: string,
  options?: { limit?: number; offset?: number }
): Promise<AccountTransactionsPage> {
  return findTransactionsPageByAccountId(db, accountId, {
    limit: options?.limit ?? 40,
    offset: options?.offset ?? 0,
  });
}

/**
 * 获取基于历史收支流水派生的分类账户记忆快照，用于记账页按分类自动带出上次使用账户。
 */
export async function getCategoryAccountMemory(
  db: SqlExecutor
): Promise<CategoryAccountMemory> {
  return findCategoryAccountMemory(db);
}

/**
 * 多维账单搜索与分页查询（支持关键词、类型、分类含二级、账户、日期区间与金额区间）。
 */
export async function searchTransactions(
  db: SqlExecutor,
  filter: TransactionSearchFilter
): Promise<TransactionSearchPage> {
  return searchTransactionsPage(db, filter);
}

/**
 * 批量原子记账：先全量校验所有条目，再在单一 SQLite 事务内写入全部流水并合并更新账户余额（全成功或全回滚）。
 */
export async function createTransactionsBatch(
  db: SqlExecutor,
  rawInputs: readonly CreateTransactionInput[]
): Promise<Transaction[]> {
  if (rawInputs.length === 0) {
    throw new Error('请至少添加一笔有效账目');
  }
  const normalizedList = rawInputs.map((item) => normalizeTransactionInput(item));
  const now = new Date().toISOString();
  let records: Transaction[] = [];
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'transactions_batched',
    message: '批量记账',
    context: () => ({
      count: records.length,
      entries: records.map((record) => ({
        id: record.id,
        type: record.type,
        amountCents: record.amountCents,
      })),
      accountBalances: { before: beforeBalances, after: afterBalances },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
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
      }),
  });
}
