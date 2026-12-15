import type { SqlExecutor } from '../../../db/types';
import { getTodayIsoDate, shiftIsoDate } from '../../../shared/date/date';
import { createId } from '../../../shared/id/id';
import { findAccountById } from '../../accounts/repository';
import { depositMaturityDate } from '../../accounts/rules/interest-rules';
import type { Account } from '../../accounts/types';
import { findCategories, findCategoryById } from '../../categories/repository';
import { checkAccountTransactionRestriction, REPAYMENT_FEE_NOTE } from '../rules';
import type { BalanceDelta, CreateTransactionInput, Transaction } from '../types';

export async function verifyTransactionReferences(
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
export function transactionLogSnapshot(record: Transaction): Record<string, unknown> {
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
export async function readBalanceSnapshots(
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
export function assertFeeSourceAllowed(source: Account): void {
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

export async function buildFeeRecord(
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
export async function advanceInterestStart(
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
export async function resolveFeeCategoryId(tx: SqlExecutor): Promise<string | null> {
  const categories = await findCategories(tx, { type: 'expense' });
  return (
    categories.find((c) => c.id === 'cat_exp_other')?.id ??
    categories.find((c) => c.parentId === null)?.id ??
    null
  );
}
