import type { SqlExecutor } from '../../db/types';
import type { CategoryAccountMemory, Transaction } from './types';

interface CategoryAccountMemoryRow {
  type: 'expense' | 'income';
  category_id: string;
  root_category_id: string;
  account_id: string;
}

export async function insertTransactionRow(
  db: SqlExecutor,
  txRecord: Transaction
): Promise<void> {
  await db.run(
    `INSERT INTO transactions (
      id, type, amount_cents, currency, exchange_rate, base_amount_minor, to_amount_minor,
      category_id, account_id, to_account_id, refund_of_id,
      fee_of_id, cycle_statement_date, counterparty,
      adjustment_kind, adjustment_delta_cents, balance_before_cents, balance_after_cents,
      occurred_on, note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      txRecord.id,
      txRecord.type,
      txRecord.amountCents,
      txRecord.currency ?? 'CNY',
      txRecord.exchangeRate ?? 1,
      txRecord.baseAmountMinor ?? txRecord.amountCents,
      txRecord.toAmountMinor ?? null,
      txRecord.categoryId,
      txRecord.accountId,
      txRecord.toAccountId,
      txRecord.refundOfId,
      txRecord.feeOfId,
      txRecord.cycleStatementDate,
      txRecord.counterparty,
      txRecord.adjustmentKind,
      txRecord.adjustmentDeltaCents,
      txRecord.balanceBeforeCents,
      txRecord.balanceAfterCents,
      txRecord.occurredOn,
      txRecord.note,
      txRecord.createdAt,
      txRecord.updatedAt,
    ]
  );
}

export async function updateTransactionRow(
  db: SqlExecutor,
  txRecord: Transaction
): Promise<number> {
  const res = await db.run(
    `UPDATE transactions
     SET type = ?, amount_cents = ?, currency = ?, exchange_rate = ?, base_amount_minor = ?,
         to_amount_minor = ?, category_id = ?, account_id = ?, to_account_id = ?,
         refund_of_id = ?, fee_of_id = ?, cycle_statement_date = ?, counterparty = ?,
         adjustment_kind = ?, adjustment_delta_cents = ?, balance_before_cents = ?, balance_after_cents = ?,
         occurred_on = ?, note = ?, updated_at = ?
     WHERE id = ?`,
    [
      txRecord.type,
      txRecord.amountCents,
      txRecord.currency ?? 'CNY',
      txRecord.exchangeRate ?? 1,
      txRecord.baseAmountMinor ?? txRecord.amountCents,
      txRecord.toAmountMinor ?? null,
      txRecord.categoryId,
      txRecord.accountId,
      txRecord.toAccountId,
      txRecord.refundOfId,
      txRecord.feeOfId,
      txRecord.cycleStatementDate,
      txRecord.counterparty,
      txRecord.adjustmentKind,
      txRecord.adjustmentDeltaCents,
      txRecord.balanceBeforeCents,
      txRecord.balanceAfterCents,
      txRecord.occurredOn,
      txRecord.note,
      txRecord.updatedAt,
      txRecord.id,
    ]
  );
  return res.changes;
}

export async function updateRefundsCategoryByOriginalId(
  db: SqlExecutor,
  originalTransactionId: string,
  categoryId: string,
  updatedAt: string
): Promise<number> {
  const res = await db.run(
    'UPDATE transactions SET category_id = ?, updated_at = ? WHERE refund_of_id = ?',
    [categoryId, updatedAt, originalTransactionId]
  );
  return res.changes;
}

export async function deleteRefundsByOriginalId(
  db: SqlExecutor,
  originalTransactionId: string
): Promise<number> {
  const res = await db.run('DELETE FROM transactions WHERE refund_of_id = ?', [
    originalTransactionId,
  ]);
  return res.changes;
}

export async function deleteTransactionRow(db: SqlExecutor, id: string): Promise<number> {
  const res = await db.run('DELETE FROM transactions WHERE id = ?', [id]);
  return res.changes;
}

/**
 * 从既有收支流水实时派生「分类 → 最近使用活跃账户」记忆快照。
 */
export async function findCategoryAccountMemory(
  db: SqlExecutor
): Promise<CategoryAccountMemory> {
  const rows = await db.getAll<CategoryAccountMemoryRow>(
    `WITH ranked AS (
      SELECT
        t.type,
        t.category_id,
        COALESCE(c.parent_id, c.id) AS root_category_id,
        t.account_id,
        t.created_at,
        t.rowid AS row_seq,
        ROW_NUMBER() OVER (
          PARTITION BY t.category_id
          ORDER BY t.created_at DESC, t.rowid DESC
        ) AS rn
      FROM transactions t
      INNER JOIN accounts a ON a.id = t.account_id
      INNER JOIN categories c ON c.id = t.category_id
      WHERE t.type IN ('expense', 'income')
        AND a.is_archived = 0
        AND a.is_selectable = 1
        AND a.template_type NOT IN ('debt', 'lent')
        AND (t.type = 'income' OR a.template_type != 'investment')
    )
    SELECT type, category_id, root_category_id, account_id
    FROM ranked
    WHERE rn = 1
    ORDER BY created_at DESC, row_seq DESC`
  );

  const byCategoryId: Record<string, string> = {};
  const byRootCategoryId: Record<string, string> = {};
  const byType: Partial<Record<'expense' | 'income', string>> = {};

  for (const row of rows) {
    if (!byCategoryId[row.category_id]) {
      byCategoryId[row.category_id] = row.account_id;
    }
    if (!byRootCategoryId[row.root_category_id]) {
      byRootCategoryId[row.root_category_id] = row.account_id;
    }
    if (!byType[row.type]) {
      byType[row.type] = row.account_id;
    }
  }

  return { byCategoryId, byRootCategoryId, byType };
}
