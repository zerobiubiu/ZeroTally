import type { SqlExecutor } from '../../db/types';
import { buildTransactionSearchWhere, normalizeSearchPagination } from './search-rules';
import type {
  AdjustmentKind,
  CategoryAccountMemory,
  MonthlySummary,
  Transaction,
  TransactionListItem,
  TransactionSearchFilter,
  TransactionSearchPage,
  TransactionType,
} from './types';

interface TransactionRow {
  id: string;
  type: TransactionType;
  amount_cents: number;
  category_id: string | null;
  account_id: string;
  to_account_id: string | null;
  refund_of_id: string | null;
  fee_of_id: string | null;
  cycle_statement_date: string | null;
  counterparty: string;
  adjustment_kind: AdjustmentKind | null;
  adjustment_delta_cents: number | null;
  balance_before_cents: number | null;
  balance_after_cents: number | null;
  occurred_on: string;
  note: string;
  created_at: string;
  updated_at: string;
}

interface TransactionJoinRow extends TransactionRow {
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
  category_parent_id: string | null;
  category_parent_name: string | null;
  category_parent_icon: string | null;
  category_parent_color: string | null;
  account_name: string;
  to_account_name: string | null;
  refunded_cents: number;
  refund_of_occurred_on: string | null;
}

interface SumRow {
  total: number | null;
}

interface SearchSummaryRow {
  total_count: number;
  expense_cents: number | null;
  income_cents: number | null;
  refund_cents: number | null;
}

interface PeriodSummaryRow {
  total_count: number;
  raw_expense_cents: number | null;
  income_cents: number | null;
  transfer_cents: number | null;
  refund_cents: number | null;
}

interface CategoryAccountMemoryRow {
  type: 'expense' | 'income';
  category_id: string;
  root_category_id: string;
  account_id: string;
}

function mapTransactionRow(row: TransactionRow): Transaction {
  return {
    id: row.id,
    type: row.type,
    amountCents: row.amount_cents,
    categoryId: row.category_id,
    accountId: row.account_id,
    toAccountId: row.to_account_id,
    refundOfId: row.refund_of_id,
    feeOfId: row.fee_of_id,
    cycleStatementDate: row.cycle_statement_date,
    counterparty: row.counterparty,
    adjustmentKind: row.adjustment_kind,
    adjustmentDeltaCents: row.adjustment_delta_cents,
    balanceBeforeCents: row.balance_before_cents,
    balanceAfterCents: row.balance_after_cents,
    occurredOn: row.occurred_on,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTransactionJoinRow(row: TransactionJoinRow): TransactionListItem {
  return {
    ...mapTransactionRow(row),
    categoryName: row.category_name,
    categoryIcon: row.category_icon,
    categoryColor: row.category_color,
    categoryParentId: row.category_parent_id,
    categoryParentName: row.category_parent_name,
    categoryParentIcon: row.category_parent_icon,
    categoryParentColor: row.category_parent_color,
    accountName: row.account_name,
    toAccountName: row.to_account_name,
    refundedCents: row.refunded_cents ?? 0,
    refundOfOccurredOn: row.refund_of_occurred_on ?? null,
  };
}

const TRANSACTION_LIST_SELECT = `
SELECT
  t.id,
  t.type,
  t.amount_cents,
  t.category_id,
  t.account_id,
  t.to_account_id,
  t.refund_of_id,
  t.fee_of_id,
  t.cycle_statement_date,
  t.counterparty,
  t.adjustment_kind,
  t.adjustment_delta_cents,
  t.balance_before_cents,
  t.balance_after_cents,
  t.occurred_on,
  t.note,
  t.created_at,
  t.updated_at,
  c.name AS category_name,
  c.icon AS category_icon,
  c.color AS category_color,
  p.id AS category_parent_id,
  p.name AS category_parent_name,
  p.icon AS category_parent_icon,
  p.color AS category_parent_color,
  a1.name AS account_name,
  a2.name AS to_account_name,
  ro.occurred_on AS refund_of_occurred_on,
  COALESCE(
    (SELECT SUM(r.amount_cents) FROM transactions r WHERE r.refund_of_id = t.id),
    0
  ) AS refunded_cents
FROM transactions t
LEFT JOIN categories c ON c.id = t.category_id
LEFT JOIN categories p ON p.id = c.parent_id
INNER JOIN accounts a1 ON a1.id = t.account_id
LEFT JOIN accounts a2 ON a2.id = t.to_account_id
LEFT JOIN transactions ro ON ro.id = t.refund_of_id
`;

export async function findTransactionById(
  db: SqlExecutor,
  id: string
): Promise<Transaction | null> {
  const row = await db.getFirst<TransactionRow>('SELECT * FROM transactions WHERE id = ?', [id]);
  return row ? mapTransactionRow(row) : null;
}

export async function findTransactionDetailById(
  db: SqlExecutor,
  id: string
): Promise<TransactionListItem | null> {
  const row = await db.getFirst<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT} WHERE t.id = ?`,
    [id]
  );
  return row ? mapTransactionJoinRow(row) : null;
}

/** 列表展示与搜索时隐藏任何历史遗留的期初余额调账记录（不再向用户展示期初流水） */
const VISIBLE_TX_CLAUSE_ALIASED = "NOT (t.type = 'adjustment' AND t.adjustment_kind = 'opening')";
const VISIBLE_TX_CLAUSE_PLAIN = "NOT (type = 'adjustment' AND adjustment_kind = 'opening')";

export async function findTransactionsByDateRange(
  db: SqlExecutor,
  startIso: string,
  endIso: string
): Promise<TransactionListItem[]> {
  const rows = await db.getAll<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT}
     WHERE t.occurred_on >= ? AND t.occurred_on <= ? AND ${VISIBLE_TX_CLAUSE_ALIASED}
     ORDER BY t.occurred_on DESC, t.created_at DESC`,
    [startIso, endIso]
  );
  return rows.map(mapTransactionJoinRow);
}

export async function findAllTransactions(db: SqlExecutor): Promise<TransactionListItem[]> {
  const rows = await db.getAll<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT}
     ORDER BY t.occurred_on DESC, t.created_at DESC`
  );
  return rows.map(mapTransactionJoinRow);
}

export async function findAllTransactionsForExport(
  db: SqlExecutor
): Promise<TransactionListItem[]> {
  return findAllTransactions(db);
}

export async function findTransactionsByAccountId(
  db: SqlExecutor,
  accountId: string,
  limit = 100
): Promise<TransactionListItem[]> {
  const rows = await db.getAll<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT}
     WHERE (t.account_id = ? OR t.to_account_id = ?) AND ${VISIBLE_TX_CLAUSE_ALIASED}
     ORDER BY t.occurred_on DESC, t.created_at DESC
     LIMIT ?`,
    [accountId, accountId, limit]
  );
  return rows.map(mapTransactionJoinRow);
}

/**
 * 在 SQLite 层直接计算周期汇总（与 rules.ts computeMonthlySummary 口径完全一致：
 * 转账、还款与调账不计入收支，退款抵扣支出，净支出 = 支出 - 退款），免去分页首屏拉全表。
 */
export async function summarizeTransactionsByDateRange(
  db: SqlExecutor,
  startIso?: string | null,
  endIso?: string | null
): Promise<MonthlySummary> {
  const whereClauses: string[] = [VISIBLE_TX_CLAUSE_PLAIN];
  const params: string[] = [];
  if (startIso) {
    whereClauses.push('occurred_on >= ?');
    params.push(startIso);
  }
  if (endIso) {
    whereClauses.push('occurred_on <= ?');
    params.push(endIso);
  }
  const whereSql = `WHERE ${whereClauses.join(' AND ')}`;
  const row = await db.getFirst<PeriodSummaryRow>(
    `SELECT
       COUNT(*) AS total_count,
       SUM(CASE WHEN type = 'expense' THEN amount_cents ELSE 0 END) AS raw_expense_cents,
       SUM(CASE WHEN type = 'income' THEN amount_cents ELSE 0 END) AS income_cents,
       SUM(CASE WHEN type = 'transfer' THEN amount_cents ELSE 0 END) AS transfer_cents,
       SUM(CASE WHEN type = 'refund' THEN amount_cents ELSE 0 END) AS refund_cents
     FROM transactions
     ${whereSql}`,
    params
  );

  const rawExpense = row?.raw_expense_cents ?? 0;
  const refundCents = row?.refund_cents ?? 0;
  const expenseCents = rawExpense - refundCents;
  const incomeCents = row?.income_cents ?? 0;

  return {
    expenseCents,
    incomeCents,
    balanceCents: incomeCents - expenseCents,
    transferCents: row?.transfer_cents ?? 0,
    refundCents,
    transactionCount: row?.total_count ?? 0,
  };
}

/**
 * 按日期区间分页查询明细流水（多查 1 条探测 hasMore，无需额外 COUNT）。
 */
export async function findTransactionsPageByDateRange(
  db: SqlExecutor,
  options: {
    startIso?: string | null;
    endIso?: string | null;
    limit: number;
    offset: number;
  }
): Promise<{ items: TransactionListItem[]; hasMore: boolean }> {
  const limit = Math.max(1, Math.trunc(options.limit));
  const offset = Math.max(0, Math.trunc(options.offset));
  const whereClauses: string[] = [VISIBLE_TX_CLAUSE_ALIASED];
  const params: (string | number)[] = [];

  if (options.startIso) {
    whereClauses.push('t.occurred_on >= ?');
    params.push(options.startIso);
  }
  if (options.endIso) {
    whereClauses.push('t.occurred_on <= ?');
    params.push(options.endIso);
  }
  const whereSql = `WHERE ${whereClauses.join(' AND ')}`;

  const rows = await db.getAll<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT}
     ${whereSql}
     ORDER BY t.occurred_on DESC, t.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit + 1, offset]
  );

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  return {
    items: pageRows.map(mapTransactionJoinRow),
    hasMore,
  };
}

/**
 * 分页查询单账户关联流水（无 1000 笔硬截断，支持任意深度历史翻页）。
 */
export async function findTransactionsPageByAccountId(
  db: SqlExecutor,
  accountId: string,
  options: { limit: number; offset: number }
): Promise<{ items: TransactionListItem[]; hasMore: boolean }> {
  const limit = Math.max(1, Math.trunc(options.limit));
  const offset = Math.max(0, Math.trunc(options.offset));
  const rows = await db.getAll<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT}
     WHERE (t.account_id = ? OR t.to_account_id = ?) AND ${VISIBLE_TX_CLAUSE_ALIASED}
     ORDER BY t.occurred_on DESC, t.created_at DESC
     LIMIT ? OFFSET ?`,
    [accountId, accountId, limit + 1, offset]
  );

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  return {
    items: pageRows.map(mapTransactionJoinRow),
    hasMore,
  };
}

/**
 * 多维账单搜索与分页查询（参数化 WHERE + 单次汇总统计 + LIMIT/OFFSET 懒加载）。
 */
export async function searchTransactionsPage(
  db: SqlExecutor,
  filter: TransactionSearchFilter
): Promise<TransactionSearchPage> {
  const { whereSql: rawWhereSql, params } = buildTransactionSearchWhere(filter);
  const whereSql = rawWhereSql
    ? `${rawWhereSql} AND ${VISIBLE_TX_CLAUSE_ALIASED}`
    : `WHERE ${VISIBLE_TX_CLAUSE_ALIASED}`;
  const { limit, offset } = normalizeSearchPagination(filter);

  const summaryRow = await db.getFirst<SearchSummaryRow>(
    `SELECT
       COUNT(*) AS total_count,
       SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END) AS expense_cents,
       SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END) AS income_cents,
       SUM(CASE WHEN t.type = 'refund' THEN t.amount_cents ELSE 0 END) AS refund_cents
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN categories p ON p.id = c.parent_id
     INNER JOIN accounts a1 ON a1.id = t.account_id
     LEFT JOIN accounts a2 ON a2.id = t.to_account_id
     ${whereSql}`,
    params
  );

  const totalCount = summaryRow?.total_count ?? 0;
  const rows = await db.getAll<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT}
     ${whereSql}
     ORDER BY t.occurred_on DESC, t.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: rows.map(mapTransactionJoinRow),
    totalCount,
    totalExpenseCents: summaryRow?.expense_cents ?? 0,
    totalIncomeCents: summaryRow?.income_cents ?? 0,
    totalRefundCents: summaryRow?.refund_cents ?? 0,
    hasMore: offset + rows.length < totalCount,
  };
}

export async function findRefundRowsByOriginalId(
  db: SqlExecutor,
  originalTransactionId: string
): Promise<Transaction[]> {
  const rows = await db.getAll<TransactionRow>(
    'SELECT * FROM transactions WHERE refund_of_id = ? ORDER BY occurred_on DESC, created_at DESC',
    [originalTransactionId]
  );
  return rows.map(mapTransactionRow);
}

export async function findRefundDetailsByOriginalId(
  db: SqlExecutor,
  originalTransactionId: string
): Promise<TransactionListItem[]> {
  const rows = await db.getAll<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT}
     WHERE t.refund_of_id = ?
     ORDER BY t.occurred_on DESC, t.created_at DESC`,
    [originalTransactionId]
  );
  return rows.map(mapTransactionJoinRow);
}

export async function sumRefundsByOriginalId(
  db: SqlExecutor,
  originalTransactionId: string,
  excludeRefundId?: string
): Promise<number> {
  if (excludeRefundId) {
    const row = await db.getFirst<SumRow>(
      'SELECT SUM(amount_cents) AS total FROM transactions WHERE refund_of_id = ? AND id != ?',
      [originalTransactionId, excludeRefundId]
    );
    return row?.total ?? 0;
  }
  const row = await db.getFirst<SumRow>(
    'SELECT SUM(amount_cents) AS total FROM transactions WHERE refund_of_id = ?',
    [originalTransactionId]
  );
  return row?.total ?? 0;
}

/** 单账户日期区间只读聚合（信用账期展示）：净支出 = 支出 − 退款，转账 / 还款 / 收入不计 */
export async function summarizeAccountTransactionsByDateRange(
  db: SqlExecutor,
  accountId: string,
  startIso: string,
  endIso: string
): Promise<{ expenseCents: number; refundCents: number; netExpenseCents: number }> {
  const row = await db.getFirst<{ expense_cents: number | null; refund_cents: number | null }>(
    `SELECT
       SUM(CASE WHEN type = 'expense' THEN amount_cents ELSE 0 END) AS expense_cents,
       SUM(CASE WHEN type = 'refund' THEN amount_cents ELSE 0 END) AS refund_cents
     FROM transactions
     WHERE account_id = ? AND occurred_on >= ? AND occurred_on <= ?`,
    [accountId, startIso, endIso]
  );
  const expenseCents = row?.expense_cents ?? 0;
  const refundCents = row?.refund_cents ?? 0;
  return { expenseCents, refundCents, netExpenseCents: expenseCents - refundCents };
}

/** 账户最早支出日期（账期枚举起点）；无支出为 null */
export async function findEarliestExpenseDate(
  db: SqlExecutor,
  accountId: string
): Promise<string | null> {
  const row = await db.getFirst<{ min_on: string | null }>(
    `SELECT MIN(occurred_on) AS min_on FROM transactions WHERE account_id = ? AND type = 'expense'`,
    [accountId]
  );
  return row?.min_on ?? null;
}

/** 查找某笔还款关联的手续费支出流水 */
export async function findRepaymentFeeRows(
  db: SqlExecutor,
  repaymentId: string
): Promise<Transaction[]> {
  const rows = await db.getAll<TransactionRow>(
    'SELECT * FROM transactions WHERE fee_of_id = ? ORDER BY created_at ASC',
    [repaymentId]
  );
  return rows.map(mapTransactionRow);
}

/** 按所还账期汇总某信用账户的指定账期还款（键为出账日） */
export async function sumRepaymentsByCycle(
  db: SqlExecutor,
  accountId: string
): Promise<Record<string, number>> {
  const rows = await db.getAll<{ cycle_statement_date: string; total: number }>(
    `SELECT cycle_statement_date, SUM(amount_cents) AS total
     FROM transactions
     WHERE type = 'repayment' AND account_id = ? AND cycle_statement_date IS NOT NULL
     GROUP BY cycle_statement_date`,
    [accountId]
  );
  return Object.fromEntries(rows.map((row) => [row.cycle_statement_date, row.total]));
}

/** 查询信用账户在指定账期区间内的消费与关联退款明细（供账期详情二级页展示） */
export async function findAccountCycleSpendingItems(
  db: SqlExecutor,
  accountId: string,
  startIso: string,
  endIso: string
): Promise<TransactionListItem[]> {
  const rows = await db.getAll<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT}
     WHERE t.account_id = ?
       AND t.type IN ('expense', 'refund')
       AND t.occurred_on >= ?
       AND t.occurred_on <= ?
     ORDER BY t.occurred_on DESC, t.created_at DESC`,
    [accountId, startIso, endIso]
  );
  return rows.map(mapTransactionJoinRow);
}

/** 查询信用账户明确指定归属该账期的还款明细（供账期详情二级页展示） */
export async function findAccountCycleRepayments(
  db: SqlExecutor,
  accountId: string,
  statementDate: string
): Promise<TransactionListItem[]> {
  const rows = await db.getAll<TransactionJoinRow>(
    `${TRANSACTION_LIST_SELECT}
     WHERE t.account_id = ?
       AND t.type = 'repayment'
       AND t.cycle_statement_date = ?
     ORDER BY t.occurred_on DESC, t.created_at DESC`,
    [accountId, statementDate]
  );
  return rows.map(mapTransactionJoinRow);
}

/** 读取账户参与的全部流水（计息分段与对方子账只读聚合用） */
export async function findRawTransactionsByAccountId(
  db: SqlExecutor,
  accountId: string
): Promise<Transaction[]> {
  const rows = await db.getAll<TransactionRow>(
    'SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ? ORDER BY occurred_on ASC',
    [accountId, accountId]
  );
  return rows.map(mapTransactionRow);
}

export async function insertTransactionRow(
  db: SqlExecutor,
  txRecord: Transaction
): Promise<void> {
  await db.run(
    `INSERT INTO transactions (
      id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
      fee_of_id, cycle_statement_date, counterparty,
      adjustment_kind, adjustment_delta_cents, balance_before_cents, balance_after_cents,
      occurred_on, note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      txRecord.id,
      txRecord.type,
      txRecord.amountCents,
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
     SET type = ?, amount_cents = ?, category_id = ?, account_id = ?, to_account_id = ?,
         refund_of_id = ?, fee_of_id = ?, cycle_statement_date = ?, counterparty = ?,
         adjustment_kind = ?, adjustment_delta_cents = ?, balance_before_cents = ?, balance_after_cents = ?,
         occurred_on = ?, note = ?, updated_at = ?
     WHERE id = ?`,
    [
      txRecord.type,
      txRecord.amountCents,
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
 * 从既有收支流水实时派生「分类 → 最近使用活跃账户」记忆快照：
 * - 仅统计 expense / income（排除 transfer 与 refund，防止退款入账污染消费分类记忆）
 * - 仅匹配当前未归档且可选账户（is_archived = 0 且 is_selectable = 1），归档或关闭可选后自动平滑退回历史活跃账户
 * - 按操作时间 created_at DESC（同毫秒以 rowid DESC 决胜），而非账单日期 occurred_on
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
