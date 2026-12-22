import type { SqlExecutor } from '../../db/types';
import { normalizeCurrencyCode } from '../../shared/currency/currency';
import { buildTransactionSearchWhere, normalizeSearchPagination } from './search-rules';
import type {
  AdjustmentKind,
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
  currency: string;
  exchange_rate: number;
  base_amount_minor: number;
  to_amount_minor: number | null;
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
  account_currency: string;
  to_account_currency: string | null;
  refunded_cents: number;
  refunded_base_minor: number;
  offset_refunds: number;
  refund_of_occurred_on: string | null;
}

interface SumRow {
  total: number | null;
}

interface LedgerSummaryRow {
  total_count: number;
  expense_cents: number | null;
  income_cents: number | null;
  refund_cents: number | null;
}

interface SearchSummaryRow extends LedgerSummaryRow {
  original_expense_cents: number | null;
}

interface PeriodSummaryRow extends LedgerSummaryRow {
  transfer_cents: number | null;
}

function mapTransactionRow(row: TransactionRow): Transaction {
  return {
    id: row.id,
    type: row.type,
    amountCents: row.amount_cents,
    currency: normalizeCurrencyCode(row.currency),
    exchangeRate: row.exchange_rate,
    baseAmountMinor: row.base_amount_minor,
    toAmountMinor: row.to_amount_minor,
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
    accountCurrency: normalizeCurrencyCode(row.account_currency),
    toAccountCurrency: row.to_account_currency
      ? normalizeCurrencyCode(row.to_account_currency)
      : null,
    refundedCents: row.refunded_cents,
    refundedBaseMinor: row.refunded_base_minor ?? 0,
    offsetRefunds: row.offset_refunds === 1,
    refundOfOccurredOn: row.refund_of_occurred_on ?? null,
  };
}

const TRANSACTION_LIST_SELECT = `
SELECT
  t.id,
  t.type,
  t.amount_cents,
  t.currency,
  t.exchange_rate,
  t.base_amount_minor,
  t.to_amount_minor,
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
  a1.currency AS account_currency,
  a2.name AS to_account_name,
  a2.currency AS to_account_currency,
  ro.occurred_on AS refund_of_occurred_on,
  t.refunded_cents,
  t.refunded_base_minor,
  t.offset_refunds
FROM ledger_transactions t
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

/** 在 SQLite 层按收支视图计算完整周期汇总，不依赖当前页包含哪些退款。 */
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
       SUM(expense_cents) AS expense_cents,
       SUM(income_cents) AS income_cents,
       SUM(CASE WHEN type = 'transfer' THEN base_amount_minor ELSE 0 END) AS transfer_cents,
       SUM(CASE WHEN type = 'refund' THEN base_amount_minor ELSE 0 END) AS refund_cents
     FROM ledger_transactions
     ${whereSql}`,
    params
  );

  const expenseCents = row?.expense_cents ?? 0;
  const incomeCents = row?.income_cents ?? 0;

  return {
    expenseCents,
    incomeCents,
    balanceCents: incomeCents - expenseCents,
    transferCents: row?.transfer_cents ?? 0,
    refundCents: row?.refund_cents ?? 0,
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
       SUM(CASE WHEN t.type = 'expense' THEN t.base_amount_minor ELSE 0 END) AS original_expense_cents,
       SUM(t.expense_cents) AS expense_cents,
       SUM(t.income_cents) AS income_cents,
       SUM(CASE WHEN t.type = 'refund' THEN t.base_amount_minor ELSE 0 END) AS refund_cents
     FROM ledger_transactions t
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
    totalOriginalExpenseCents: summaryRow?.original_expense_cents ?? 0,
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

/** 查询指定分类近一段时间内出现频次最高的历史备注（最多 limit 条，去重） */
export async function findFrequentCategoryNotes(
  db: SqlExecutor,
  categoryId: string,
  sinceIso: string,
  limit: number
): Promise<string[]> {
  const rows = await db.getAll<{ note: string }>(
    `SELECT note
     FROM transactions
     WHERE category_id = ?
       AND occurred_on >= ?
       AND type IN ('expense', 'income')
       AND TRIM(note) <> ''
     GROUP BY note
     ORDER BY COUNT(*) DESC, MAX(occurred_on) DESC, MAX(created_at) DESC
     LIMIT ?`,
    [categoryId, sinceIso, limit]
  );
  return rows.map((row) => row.note.trim()).filter((note) => note.length > 0);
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

export {
  deleteRefundsByOriginalId,
  deleteTransactionRow,
  findCategoryAccountMemory,
  insertTransactionRow,
  updateRefundsCategoryByOriginalId,
  updateTransactionRow,
} from './repository-mutations';
