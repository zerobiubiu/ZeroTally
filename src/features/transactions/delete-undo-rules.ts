import type { Transaction, TransactionListItem } from './types';

/**
 * 是否允许「直接删除 + 底部撤销」而跳过二次确认：
 * - 仅普通支出 / 收入 / 转账；
 * - 无关联退款、无手续费关联、非还款 / 退款 / 调账等复合记录；
 * - 报销标记等额外关联由调用方再行核验，命中时回退二次确认。
 */
export function canDeleteDirectlyWithUndo(
  item: Pick<TransactionListItem, 'type' | 'refundedCents' | 'feeOfId'>
): boolean {
  if (item.feeOfId) return false;
  if (item.type === 'expense') return (item.refundedCents ?? 0) === 0;
  return item.type === 'income' || item.type === 'transfer';
}

/** 从列表展示项剥离连接字段，得到可原样恢复的纯交易快照 */
export function toTransactionSnapshot(item: TransactionListItem): Transaction {
  return {
    id: item.id,
    type: item.type,
    amountCents: item.amountCents,
    categoryId: item.categoryId,
    accountId: item.accountId,
    toAccountId: item.toAccountId,
    refundOfId: item.refundOfId,
    feeOfId: item.feeOfId,
    cycleStatementDate: item.cycleStatementDate,
    counterparty: item.counterparty,
    adjustmentKind: item.adjustmentKind,
    adjustmentDeltaCents: item.adjustmentDeltaCents,
    balanceBeforeCents: item.balanceBeforeCents,
    balanceAfterCents: item.balanceAfterCents,
    occurredOn: item.occurredOn,
    note: item.note,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}
