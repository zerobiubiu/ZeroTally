import type { SqlExecutor } from '../../db/types';
import { normalizeCurrencyCode, type CurrencyCode } from '../../shared/currency/currency';
import type {
  Account,
  AccountCategory,
  AccountKind,
  AccountTemplateType,
  StatementDayRule,
} from './types';

interface AccountRow {
  id: string;
  name: string;
  kind: AccountKind;
  category: AccountCategory;
  template_type: AccountTemplateType;
  currency: string;
  balance_cents: number;
  include_in_net_worth: number;
  include_in_total_assets: number;
  is_selectable: number;
  icon: string;
  color: string;
  note: string;
  card_number: string;
  bank_name: string;
  bank_branch: string;
  opened_on: string;
  statement_day: number | null;
  statement_day_rule: StatementDayRule | null;
  repayment_day: number | null;
  credit_limit_cents: number | null;
  counterparty: string | null;
  interest_rate_bp: number | null;
  interest_start_date: string | null;
  deposit_term_months: number | null;
  deposit_start_date: string | null;
  reminder_days_before: number | null;
  is_archived: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface MaxSortRow {
  max_order: number | null;
}

function mapAccountRow(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    category: row.category,
    templateType: row.template_type,
    currency: normalizeCurrencyCode(row.currency),
    balanceCents: row.balance_cents,
    includeInNetWorth: row.include_in_net_worth === 1,
    includeInTotalAssets: row.include_in_total_assets === 1,
    isSelectable: row.is_selectable === 1,
    icon: row.icon,
    color: row.color,
    note: row.note,
    cardNumber: row.card_number,
    bankName: row.bank_name,
    bankBranch: row.bank_branch,
    openedOn: row.opened_on,
    statementDay: row.statement_day,
    statementDayRule: row.statement_day_rule === 'current' ? 'current' : 'next',
    repaymentDay: row.repayment_day,
    creditLimitCents: row.credit_limit_cents,
    counterparty: row.counterparty,
    interestRateBp: row.interest_rate_bp,
    interestStartDate: row.interest_start_date,
    depositTermMonths: row.deposit_term_months,
    depositStartDate: row.deposit_start_date,
    reminderDaysBefore: row.reminder_days_before,
    isArchived: row.is_archived === 1,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function findAllAccounts(
  db: SqlExecutor,
  includeArchived = false
): Promise<Account[]> {
  const sql = includeArchived
    ? `SELECT * FROM accounts ORDER BY is_archived ASC, sort_order ASC, created_at ASC`
    : `SELECT * FROM accounts WHERE is_archived = 0 ORDER BY sort_order ASC, created_at ASC`;
  const rows = await db.getAll<AccountRow>(sql);
  return rows.map(mapAccountRow);
}

export async function findAccountById(db: SqlExecutor, id: string): Promise<Account | null> {
  const row = await db.getFirst<AccountRow>('SELECT * FROM accounts WHERE id = ?', [id]);
  return row ? mapAccountRow(row) : null;
}

export async function getNextAccountSortOrder(db: SqlExecutor): Promise<number> {
  const row = await db.getFirst<MaxSortRow>('SELECT MAX(sort_order) AS max_order FROM accounts');
  return (row?.max_order ?? 0) + 10;
}

export async function insertAccountRow(db: SqlExecutor, account: Account): Promise<void> {
  await db.run(
    `INSERT INTO accounts (
      id, name, kind, category, template_type, currency, balance_cents, include_in_net_worth,
      include_in_total_assets, is_selectable, icon, color, note,
      card_number, bank_name, bank_branch, opened_on,
      statement_day, statement_day_rule, repayment_day, credit_limit_cents, counterparty,
      interest_rate_bp, interest_start_date, deposit_term_months, deposit_start_date,
      reminder_days_before, is_archived, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      account.id,
      account.name,
      account.kind,
      account.category,
      account.templateType,
      account.currency ?? 'CNY',
      account.balanceCents,
      account.includeInNetWorth ? 1 : 0,
      account.includeInTotalAssets ? 1 : 0,
      account.isSelectable ? 1 : 0,
      account.icon,
      account.color,
      account.note,
      account.cardNumber,
      account.bankName,
      account.bankBranch,
      account.openedOn,
      account.statementDay,
      account.statementDayRule ?? 'next',
      account.repaymentDay,
      account.creditLimitCents,
      account.counterparty,
      account.interestRateBp,
      account.interestStartDate,
      account.depositTermMonths,
      account.depositStartDate,
      account.reminderDaysBefore,
      account.isArchived ? 1 : 0,
      account.sortOrder,
      account.createdAt,
      account.updatedAt,
    ]
  );
}

/** 可编辑账户资料字段（模板类型与子类型创建后锁定，不在此列） */
export interface AccountEditableFields {
  name: string;
  kind: AccountKind;
  currency: CurrencyCode;
  includeInNetWorth: boolean;
  includeInTotalAssets: boolean;
  isSelectable: boolean;
  icon: string;
  color: string;
  note: string;
  cardNumber: string;
  bankName: string;
  bankBranch: string;
  openedOn: string;
  statementDay: number | null;
  statementDayRule: StatementDayRule;
  repaymentDay: number | null;
  creditLimitCents: number | null;
  counterparty: string | null;
  interestRateBp: number | null;
  interestStartDate: string | null;
  depositTermMonths: number | null;
  depositStartDate: string | null;
  reminderDaysBefore: number | null;
  updatedAt: string;
}

export async function updateAccountRow(
  db: SqlExecutor,
  id: string,
  fields: AccountEditableFields
): Promise<number> {
  const res = await db.run(
    `UPDATE accounts
     SET name = ?, kind = ?, currency = ?, include_in_net_worth = ?, include_in_total_assets = ?,
         is_selectable = ?, icon = ?, color = ?, note = ?,
         card_number = ?, bank_name = ?, bank_branch = ?, opened_on = ?,
         statement_day = ?, statement_day_rule = ?, repayment_day = ?, credit_limit_cents = ?, counterparty = ?,
         interest_rate_bp = ?, interest_start_date = ?, deposit_term_months = ?, deposit_start_date = ?,
         reminder_days_before = ?, updated_at = ?
     WHERE id = ?`,
    [
      fields.name,
      fields.kind,
      fields.currency,
      fields.includeInNetWorth ? 1 : 0,
      fields.includeInTotalAssets ? 1 : 0,
      fields.isSelectable ? 1 : 0,
      fields.icon,
      fields.color,
      fields.note,
      fields.cardNumber,
      fields.bankName,
      fields.bankBranch,
      fields.openedOn,
      fields.statementDay,
      fields.statementDayRule,
      fields.repaymentDay,
      fields.creditLimitCents,
      fields.counterparty,
      fields.interestRateBp,
      fields.interestStartDate,
      fields.depositTermMonths,
      fields.depositStartDate,
      fields.reminderDaysBefore,
      fields.updatedAt,
      id,
    ]
  );
  return res.changes;
}

/**
 * 原子增减账户余额（供交易服务在事务内调用）
 */
export async function applyAccountBalanceDelta(
  db: SqlExecutor,
  id: string,
  deltaCents: number,
  updatedAt: string
): Promise<number> {
  const res = await db.run(
    `UPDATE accounts
     SET balance_cents = balance_cents + ?, updated_at = ?
     WHERE id = ?`,
    [deltaCents, updatedAt, id]
  );
  return res.changes;
}

export async function setAccountBalanceExact(
  db: SqlExecutor,
  id: string,
  balanceCents: number,
  updatedAt: string
): Promise<number> {
  const res = await db.run(
    `UPDATE accounts
     SET balance_cents = ?, updated_at = ?
     WHERE id = ?`,
    [balanceCents, updatedAt, id]
  );
  return res.changes;
}

export async function setAccountStatementDayRuleRow(
  db: SqlExecutor,
  id: string,
  statementDayRule: StatementDayRule,
  updatedAt: string
): Promise<number> {
  const res = await db.run(
    `UPDATE accounts
     SET statement_day_rule = ?, updated_at = ?
     WHERE id = ?`,
    [statementDayRule, updatedAt, id]
  );
  return res.changes;
}

export async function setAccountArchivedFlag(
  db: SqlExecutor,
  id: string,
  isArchived: boolean,
  updatedAt: string
): Promise<number> {
  const res = await db.run(
    `UPDATE accounts
     SET is_archived = ?, updated_at = ?
     WHERE id = ?`,
    [isArchived ? 1 : 0, updatedAt, id]
  );
  return res.changes;
}

/**
 * 单事务批量重排账户 sort_order（拖拽排序落库）：按传入顺序赋 10/20/30…，
 * 未出现在列表中的账户保持原值。
 */
export async function reorderAccounts(
  db: SqlExecutor,
  orderedIds: readonly string[]
): Promise<void> {
  if (orderedIds.length === 0) {
    return;
  }
  const now = new Date().toISOString();
  await db.withTransaction(async (tx) => {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await tx.run('UPDATE accounts SET sort_order = ?, updated_at = ? WHERE id = ?', [
        (i + 1) * 10,
        now,
        orderedIds[i]!,
      ]);
    }
  });
}

export async function deleteAccountRow(db: SqlExecutor, id: string): Promise<number> {
  const res = await db.run('DELETE FROM accounts WHERE id = ?', [id]);
  return res.changes;
}
