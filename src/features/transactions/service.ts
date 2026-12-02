import type { SqlExecutor } from '../../db/types';
import { traceWriteOperation, type TraceStep } from '../../shared/diagnostics/logger';
import {
  getMonthDateRange,
  getTodayIsoDate,
  getYearDateRange,
  shiftIsoDate,
} from '../../shared/date/date';
import { createId } from '../../shared/id/id';
import { formatCentsPlain } from '../../shared/money/money';
import {
  applyAccountBalanceDelta,
  deleteAccountRow,
  findAccountById,
  findAllAccounts,
  setAccountBalanceExact,
} from '../accounts/repository';
import {
  allocateRepaymentToCycles,
  dueDateForBillingCycle,
  enumerateBillingCycles,
  type BillingCycle,
} from '../accounts/billing-cycle-rules';
import { depositMaturityDate } from '../accounts/interest-rules';
import { assertSpendableAccountRemains, validateAccountBalanceCents } from '../accounts/rules';
import { accountLogSnapshot } from '../accounts/service';
import type { Account } from '../accounts/types';
import { findCategories, findCategoryById } from '../categories/repository';
import {
  deleteTransactionRow,
  findAccountCycleRepayments,
  findAccountCycleSpendingItems,
  findAllTransactions,
  findCategoryAccountMemory,
  findEarliestExpenseDate,
  findRawTransactionsByAccountId,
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
  summarizeAccountTransactionsByDateRange,
  sumRepaymentsByCycle,
  summarizeTransactionsByDateRange,
  sumRefundsByOriginalId,
  updateRefundsCategoryByOriginalId,
  updateTransactionRow,
} from './repository';
import {
  checkAccountTransactionRestriction,
  collectCascadeRemovals,
  splitBalanceByCounterparty,
  type CounterpartyBalance,
  computeBalanceDeltas,
  computeMonthlySummary,
  groupTransactionsByDay,
  invertBalanceDeltas,
  mergeBalanceDeltas,
  normalizeRefundInput,
  normalizeRepaymentInput,
  normalizeTransactionInput,
  normalizeUpdateRepaymentInput,
  REPAYMENT_FEE_NOTE,
  sortForDeletion,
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
  const allowUnselectableLentCollect =
    input.type === 'transfer' &&
    sourceAccount.templateType === 'lent' &&
    sourceAccount.balanceCents > 0;
  if (!sourceAccount.isSelectable && !keepingOldSource && !allowUnselectableLentCollect) {
    throw new Error(`账户「${sourceAccount.name}」已设为不可选，无法用于新账目`);
  }
  // 升级前已存在的限制外账目（如投资账户支出）允许原账户原类型继续编辑
  const sourceRestriction =
    keepingOldSource && existing.type === input.type
      ? null
      : checkAccountTransactionRestriction({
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
    const allowUnselectableDebtRepay =
      targetAccount.templateType === 'debt' && targetAccount.balanceCents < 0;
    if (!targetAccount.isSelectable && !keepingOldTarget && !allowUnselectableDebtRepay) {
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

/** 诊断快照：账目写操作前后状态（含备注，保证只改备注也能追溯；文本由诊断引擎遮罩敏感内容） */
function transactionLogSnapshot(record: Transaction): Record<string, unknown> {
  return {
    id: record.id,
    type: record.type,
    amountCents: record.amountCents,
    categoryId: record.categoryId,
    accountId: record.accountId,
    toAccountId: record.toAccountId,
    refundOfId: record.refundOfId,
    feeOfId: record.feeOfId,
    cycleStatementDate: record.cycleStatementDate,
    counterparty: record.counterparty,
    ...(record.type === 'adjustment'
      ? {
          adjustmentKind: record.adjustmentKind,
          adjustmentDeltaCents: record.adjustmentDeltaCents,
          balanceBeforeCents: record.balanceBeforeCents,
          balanceAfterCents: record.balanceAfterCents,
        }
      : {}),
    occurredOn: record.occurredOn,
    note: record.note,
  };
}

/**
 * 事务内读取受影响账户余额快照（按增量顺序，供 before / after 成对入日志）。
 * 返回扁平原始值数组 [accountId, balanceCents, accountId, balanceCents, ...]：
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

/** 手续费是一笔真实支出，付款账户须允许支出（投资理财账户不可） */
function assertFeeSourceAllowed(source: Account): void {
  const restriction = checkAccountTransactionRestriction({
    templateType: source.templateType,
    accountName: source.name,
    txType: 'expense',
    role: 'account',
  });
  if (restriction) {
    throw new Error(`手续费无法从该账户支出：${restriction}`);
  }
}

async function buildFeeRecord(
  tx: SqlExecutor,
  repayment: Transaction,
  sourceAccountId: string,
  feeCents: number,
  now: string
): Promise<Transaction> {
  const categoryId = await resolveFeeCategoryId(tx);
  if (!categoryId) {
    throw new Error('缺少可用的支出分类，无法记录手续费');
  }
  return {
    id: createId('tx'),
    type: 'expense',
    amountCents: feeCents,
    categoryId,
    accountId: sourceAccountId,
    toAccountId: null,
    refundOfId: null,
    feeOfId: repayment.id,
    cycleStatementDate: null,
    counterparty: '',
    adjustmentKind: null,
    adjustmentDeltaCents: null,
    balanceBeforeCents: null,
    balanceAfterCents: null,
    occurredOn: repayment.occurredOn,
    note: REPAYMENT_FEE_NOTE,
    createdAt: now,
    updatedAt: now,
  };
}

/** 利息入账后顺延计息起点：欠款 / 借出到次日，固定存款到到期日（同条件续存） */
async function advanceInterestStart(
  tx: SqlExecutor,
  account: Account,
  now: string
): Promise<{ before: string | null; after: string }> {
  if (account.templateType === 'debt' || account.templateType === 'lent') {
    const after = shiftIsoDate(getTodayIsoDate(), 1);
    await tx.run('UPDATE accounts SET interest_start_date = ?, updated_at = ? WHERE id = ?', [
      after,
      now,
      account.id,
    ]);
    return { before: account.interestStartDate, after };
  }
  if (account.depositStartDate && account.depositTermMonths) {
    const after = depositMaturityDate(account.depositStartDate, account.depositTermMonths);
    if (after > getTodayIsoDate()) {
      throw new Error('存款尚未到期，不能入账到期利息');
    }
    await tx.run('UPDATE accounts SET deposit_start_date = ?, updated_at = ? WHERE id = ?', [
      after,
      now,
      account.id,
    ]);
    return { before: account.depositStartDate, after };
  }
  throw new Error('该账户不支持利息入账');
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
 * 若原支出已存在关联退款，则禁止切换类型、禁止将金额改小至已退总额以下，并同步更新关联退款的归属分类。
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

        const record: Transaction = {
          id: createId('tx'),
          type: 'refund',
          amountCents: normalized.amountCents,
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
        if (feeCents > 0 && input.sourceAccountId) {
          const feeRecord = await buildFeeRecord(tx, record, input.sourceAccountId, feeCents, now);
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
          step('校验付款账户', { accountId: input.sourceAccountId });
        }

        const updated: Transaction = {
          ...existing,
          amountCents: input.amountCents,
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
        if (feeCents > 0 && input.sourceAccountId) {
          if (keptFee) {
            feeAfter = {
              ...keptFee,
              amountCents: feeCents,
              accountId: input.sourceAccountId,
              occurredOn: input.occurredOn,
              updatedAt: now,
            };
            await updateTransactionRow(tx, feeAfter);
            rawDeltas.push(...invertBalanceDeltas(computeBalanceDeltas(keptFee)));
          } else {
            feeAfter = await buildFeeRecord(tx, updated, input.sourceAccountId, feeCents, now);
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
      }),
  });
}

export interface SettleAccountBalanceOptions {
  /** 是否同步生成一条平账收支记录（默认 false，仅调整账户余额不生成明细） */
  generateRecord?: boolean;
  /** 生成平账记录时的归属分类；缺省自动落到「其他收入 / 其他支出」 */
  categoryId?: string;
  /** 本次平账为利息入账：同事务顺延计息起点 */
  interestPosting?: boolean;
}

/**
 * 平账与利息入账统一编排：将账户净余额修改为目标值并返回差额。
 * 默认仅更新账户余额（不写入任何流水记录）；勾选「生成平账记录」且差额非零时，
 * 在同一 SQLite 事务内追加一条带分类的 income / expense 流水并遵循模板交易限制。
 */
export async function settleAccountBalance(
  db: SqlExecutor,
  id: string,
  targetBalanceCents: number,
  options?: SettleAccountBalanceOptions
): Promise<{ account: Account; deltaCents: number; record: Transaction | null }> {
  let beforeBalanceCents: number | null = null;
  let afterBalanceCents: number | null = null;
  let deltaCents = 0;
  let generatedRecord: Transaction | null = null;
  let interestStart: { before: string | null; after: string } | null = null;

  return traceWriteOperation({
    module: 'accounts',
    event: 'balance_settled',
    message: options?.interestPosting ? '利息入账更新余额' : '平账账户余额',
    context: () => ({
      input: { accountId: id, targetBalanceCents, ...options },
      before: { accountId: id, balanceCents: beforeBalanceCents },
      after: { accountId: id, balanceCents: afterBalanceCents },
      deltaCents,
      interestStart,
      generatedRecord: generatedRecord ? transactionLogSnapshot(generatedRecord) : null,
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const validated = validateAccountBalanceCents(targetBalanceCents);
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
          const restriction = checkAccountTransactionRestriction({
            templateType: existing.templateType,
            accountName: existing.name,
            txType: type,
            role: 'account',
          });
          if (restriction) {
            throw new Error(restriction);
          }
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
            feeOfId: null,
            cycleStatementDate: null,
            counterparty: '',
            adjustmentKind: null,
            adjustmentDeltaCents: null,
            balanceBeforeCents: null,
            balanceAfterCents: null,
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
        if (options?.interestPosting) {
          interestStart = await advanceInterestStart(tx, existing, now);
          step('顺延计息起点', interestStart);
        }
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
 * 获取全部历史时间的账单汇总与按日分组流水（隐藏历史遗留的期初余额调账项）。
 */
export async function getAllLedger(db: SqlExecutor): Promise<PeriodLedger> {
  const items = (await findAllTransactions(db)).filter(
    (item) => !(item.type === 'adjustment' && item.adjustmentKind === 'opening')
  );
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

/** 信用账户单个账期的消费统计与剩余待还 */
export interface CreditCycle extends BillingCycle {
  /** 期内原始支出总额（分，>= 0） */
  expenseCents: number;
  /** 期内关联退款总额（分，>= 0） */
  refundCents: number;
  /** 期内消费净额（分，支出 − 退款，可为负） */
  netCents: number;
  /** 本期已抵扣还款总额（含指定该期还款 + 顺抵总额，分，>= 0） */
  repaidCents: number;
  /** 抵扣还款后剩余待还（分，>= 0） */
  remainingCents: number;
  /** 该期对应的还款日（未设每月还款日为 null） */
  dueDate: string | null;
}

/** 信用账期详情二级页完整数据 */
export interface CreditCycleDetail {
  cycles: CreditCycle[];
  cycle: CreditCycle;
  spendingItems: TransactionListItem[];
  repaymentItems: TransactionListItem[];
}

/**
 * 信用账户全部账期（最早消费期 → 当前未出账期）及剩余待还，详情页、账期详情页与还款页共用同一口径。
 * 未设出账日返回空数组。
 */
export async function getCreditCycles(
  db: SqlExecutor,
  account: Account,
  todayIso: string = getTodayIsoDate()
): Promise<CreditCycle[]> {
  if (account.templateType !== 'credit' || account.statementDay === null) {
    return [];
  }
  const [earliest, repaidByCycle] = await Promise.all([
    findEarliestExpenseDate(db, account.id),
    sumRepaymentsByCycle(db, account.id),
  ]);
  const cycles = enumerateBillingCycles(
    account.statementDay,
    todayIso,
    earliest,
    account.statementDayRule
  );
  const nets = await Promise.all(
    cycles.map((cycle) =>
      summarizeAccountTransactionsByDateRange(db, account.id, cycle.startDate, cycle.endDate)
    )
  );
  const allocated = allocateRepaymentToCycles(
    cycles.map((cycle, i) => ({
      statementDate: cycle.statementDate,
      netCents: nets[i]!.netExpenseCents,
    })),
    Math.max(0, -account.balanceCents),
    repaidByCycle
  );
  return cycles.map((cycle, i) => {
    const netSummary = nets[i]!;
    const alloc = allocated[i]!;
    const owed = Math.max(0, alloc.netCents);
    return {
      ...cycle,
      expenseCents: netSummary.expenseCents,
      refundCents: netSummary.refundCents,
      netCents: alloc.netCents,
      repaidCents: Math.max(0, owed - alloc.remainingCents),
      remainingCents: alloc.remainingCents,
      dueDate: dueDateForBillingCycle(cycle.statementDate, account.repaymentDay),
    };
  });
}

/**
 * 读取指定信用账期的详情（汇总 + 期内消费/退款明细 + 指定归属该期的还款明细）。
 * 若 statementDate 未命中（例如切换出账日归属规则导致锚点变化），自动落到最接近或最新账期。
 */
export async function getCreditCycleDetail(
  db: SqlExecutor,
  account: Account,
  statementDate: string | null | undefined,
  todayIso: string = getTodayIsoDate()
): Promise<CreditCycleDetail | null> {
  const cycles = await getCreditCycles(db, account, todayIso);
  if (cycles.length === 0) {
    return null;
  }
  const matched = statementDate
    ? cycles.find((c) => c.statementDate === statementDate)
    : undefined;
  const cycle = matched ?? cycles[cycles.length - 1]!;
  const [spendingItems, repaymentItems] = await Promise.all([
    findAccountCycleSpendingItems(db, account.id, cycle.startDate, cycle.endDate),
    findAccountCycleRepayments(db, account.id, cycle.statementDate),
  ]);
  return {
    cycles,
    cycle,
    spendingItems,
    repaymentItems,
  };
}

/**
 * 读取账户余额变动流（按日计息分段用）。
 * 跳过 adjustmentKind='opening' 期初调账：当用户补建旧欠款/借出并倒签早于建户日的起息日时，
 * 期初余额代表起息时已存在的初始本金，若按今日逆推会误将历史区间本金抹零。
 */
export async function getAccountBalanceFlows(
  db: SqlExecutor,
  accountId: string
): Promise<{ occurredOn: string; deltaCents: number }[]> {
  const rows = await findRawTransactionsByAccountId(db, accountId);
  return rows
    .filter((row) => !(row.type === 'adjustment' && row.adjustmentKind === 'opening'))
    .flatMap((row) =>
      computeBalanceDeltas(row)
        .filter((delta) => delta.accountId === accountId)
        .map((delta) => ({ occurredOn: row.occurredOn, deltaCents: delta.deltaCents }))
    );
}

/**
 * 欠款 / 借出账户按对方拆分的子账（余额口径，合计恒等于账户余额）。
 * 转账记录的对方优先，未填沿用账户默认对方；期初余额与平账差额归入默认对方。
 */
export async function getCounterpartyBreakdown(
  db: SqlExecutor,
  account: Account
): Promise<CounterpartyBalance[]> {
  return splitBalanceByCounterparty(account, await findRawTransactionsByAccountId(db, account.id));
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
  const now = new Date().toISOString();
  let records: Transaction[] = [];
  let committed = false;
  let beforeBalances: (string | number | null)[] = [];
  let afterBalances: (string | number | null)[] = [];

  return traceWriteOperation({
    module: 'transactions',
    event: 'transactions_batched',
    message: '批量记账',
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
