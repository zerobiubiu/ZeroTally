import { logInfo } from '../shared/diagnostics/logger';
import type { SqlExecutor } from './types';

export const CURRENT_SCHEMA_VERSION = 12;
/** 仅在旧版 v1 升至 v2+ 时由迁移写入的一次性标记，提示种子层补齐 v2 默认二级分类 */
export const LEGACY_V2_BACKFILL_PENDING_KEY = 'pending_v2_preset_child_backfill';

const MIGRATION_V1_SQL = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('asset', 'liability')),
  category TEXT NOT NULL CHECK (category IN ('cash', 'bank', 'digital', 'investment', 'credit', 'loan', 'other')),
  balance_cents INTEGER NOT NULL DEFAULT 0,
  include_in_net_worth INTEGER NOT NULL DEFAULT 1 CHECK (include_in_net_worth IN (0, 1)),
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category_id TEXT REFERENCES categories(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  to_account_id TEXT REFERENCES accounts(id),
  occurred_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (type = 'transfer' AND category_id IS NULL AND to_account_id IS NOT NULL AND to_account_id != account_id)
    OR
    (type IN ('expense', 'income') AND category_id IS NOT NULL AND to_account_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_transactions_occurred_on
  ON transactions (occurred_on DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_account_id
  ON transactions (account_id);

CREATE INDEX IF NOT EXISTS idx_transactions_to_account_id
  ON transactions (to_account_id);

CREATE INDEX IF NOT EXISTS idx_transactions_category_id
  ON transactions (category_id);
`;

/** v2：分类支持两级（一级 parent_id 为 NULL，二级指向同类型一级分类） */
const MIGRATION_V2_SQL = `
ALTER TABLE categories ADD COLUMN parent_id TEXT REFERENCES categories(id);

CREATE INDEX IF NOT EXISTS idx_categories_parent_id
  ON categories (parent_id);
`;

/**
 * v3：交易表支持关联抵扣式退款（type 新增 'refund'，新增 refund_of_id 指向原支出记录）。
 * 因 SQLite 不支持直接 ALTER 修改 CHECK 约束，需在关闭外键检查后原子重建表并恢复索引。
 */
const MIGRATION_V3_REBUILD_SQL = `
CREATE TABLE transactions_v3 (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer', 'refund')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category_id TEXT REFERENCES categories(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  to_account_id TEXT REFERENCES accounts(id),
  refund_of_id TEXT REFERENCES transactions_v3(id),
  occurred_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (type = 'transfer' AND category_id IS NULL AND to_account_id IS NOT NULL AND to_account_id != account_id AND refund_of_id IS NULL)
    OR
    (type IN ('expense', 'income') AND category_id IS NOT NULL AND to_account_id IS NULL AND refund_of_id IS NULL)
    OR
    (type = 'refund' AND category_id IS NOT NULL AND to_account_id IS NULL AND refund_of_id IS NOT NULL AND refund_of_id != id)
  )
);

INSERT INTO transactions_v3 (
  id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
  occurred_on, note, created_at, updated_at
)
SELECT
  id, type, amount_cents, category_id, account_id, to_account_id, NULL,
  occurred_on, note, created_at, updated_at
FROM transactions;

DROP TABLE transactions;
ALTER TABLE transactions_v3 RENAME TO transactions;

CREATE INDEX IF NOT EXISTS idx_transactions_occurred_on
  ON transactions (occurred_on DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_account_id
  ON transactions (account_id);

CREATE INDEX IF NOT EXISTS idx_transactions_to_account_id
  ON transactions (to_account_id);

CREATE INDEX IF NOT EXISTS idx_transactions_category_id
  ON transactions (category_id);

CREATE INDEX IF NOT EXISTS idx_transactions_refund_of_id
  ON transactions (refund_of_id);
`;

/**
 * v4：新增应用配置表（持久化主题偏好等设置）与快捷记账模板表（支持底栏上滑一键快记与完整 JSON 导入导出）。
 */
const MIGRATION_V4_SQL = `
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quick_templates (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category_id TEXT NOT NULL REFERENCES categories(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quick_templates_sort
  ON quick_templates (sort_order ASC, created_at ASC);
`;

/**
 * v5：账户三独立统计开关（总资产 / 净资产 / 交易可选）与银行卡基础信息字段（卡号 / 银行 / 开户行 / 开户日期）。
 * include_in_total_assets 初始继承 include_in_net_worth，保证老用户总资产口径不突变；其余新字段默认开启 / 空串。
 */
const MIGRATION_V5_SQL = `
ALTER TABLE accounts ADD COLUMN include_in_total_assets INTEGER NOT NULL DEFAULT 1 CHECK (include_in_total_assets IN (0, 1));
ALTER TABLE accounts ADD COLUMN is_selectable INTEGER NOT NULL DEFAULT 1 CHECK (is_selectable IN (0, 1));
ALTER TABLE accounts ADD COLUMN card_number TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN bank_name TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN bank_branch TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN opened_on TEXT NOT NULL DEFAULT '';
UPDATE accounts SET include_in_total_assets = include_in_net_worth;
UPDATE accounts SET kind = CASE WHEN category IN ('credit', 'loan') THEN 'liability' ELSE 'asset' END;
`;

/**
 * v6：交易表支持负债还款（type 新增 'repayment'）。
 * - account_id 恒为被还款的负债账户 ID；
 * - to_account_id 为可选付款来源资产账户 ID（NULL 表示无账户直接还款，非 NULL 时须与 account_id 不同）。
 */
const MIGRATION_V6_REBUILD_SQL = `
CREATE TABLE transactions_v6 (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer', 'refund', 'repayment')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category_id TEXT REFERENCES categories(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  to_account_id TEXT REFERENCES accounts(id),
  refund_of_id TEXT REFERENCES transactions_v6(id),
  occurred_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (type = 'transfer' AND category_id IS NULL AND to_account_id IS NOT NULL AND to_account_id != account_id AND refund_of_id IS NULL)
    OR
    (type IN ('expense', 'income') AND category_id IS NOT NULL AND to_account_id IS NULL AND refund_of_id IS NULL)
    OR
    (type = 'refund' AND category_id IS NOT NULL AND to_account_id IS NULL AND refund_of_id IS NOT NULL AND refund_of_id != id)
    OR
    (type = 'repayment' AND category_id IS NULL AND (to_account_id IS NULL OR to_account_id != account_id) AND refund_of_id IS NULL)
  )
);

INSERT INTO transactions_v6 (
  id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
  occurred_on, note, created_at, updated_at
)
SELECT
  id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
  occurred_on, note, created_at, updated_at
FROM transactions;

DROP TABLE transactions;
ALTER TABLE transactions_v6 RENAME TO transactions;

CREATE INDEX IF NOT EXISTS idx_transactions_occurred_on
  ON transactions (occurred_on DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_account_id
  ON transactions (account_id);

CREATE INDEX IF NOT EXISTS idx_transactions_to_account_id
  ON transactions (to_account_id);

CREATE INDEX IF NOT EXISTS idx_transactions_category_id
  ON transactions (category_id);

CREATE INDEX IF NOT EXISTS idx_transactions_refund_of_id
  ON transactions (refund_of_id);
`;

/**
 * v7：账户模板类型与账户信息扩展（信用账期 / 欠款借出虚拟账户 / 固定存款 / 到期提醒）。
 * - template_type 按存量子类型回填：credit→credit、loan→debt、investment→investment、lent→lent、stored→stored、其余→funds；
 * - category CHECK 扩容（新增 'stored' / 'lent'），SQLite 不支持修改 CHECK，需关外键后原子重建账户表；
 * - transactions.account_id / to_account_id 外键随重建自动改指向新 accounts 表（legacy_alter_table 默认关闭）。
 */
const MIGRATION_V7_REBUILD_SQL = `
CREATE TABLE accounts_v7 (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('asset', 'liability')),
  category TEXT NOT NULL CHECK (category IN ('cash', 'bank', 'digital', 'investment', 'credit', 'loan', 'stored', 'lent', 'other')),
  template_type TEXT NOT NULL DEFAULT 'funds' CHECK (template_type IN ('credit', 'funds', 'investment', 'stored', 'debt', 'lent')),
  balance_cents INTEGER NOT NULL DEFAULT 0,
  include_in_net_worth INTEGER NOT NULL DEFAULT 1 CHECK (include_in_net_worth IN (0, 1)),
  include_in_total_assets INTEGER NOT NULL DEFAULT 1 CHECK (include_in_total_assets IN (0, 1)),
  is_selectable INTEGER NOT NULL DEFAULT 1 CHECK (is_selectable IN (0, 1)),
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  card_number TEXT NOT NULL DEFAULT '',
  bank_name TEXT NOT NULL DEFAULT '',
  bank_branch TEXT NOT NULL DEFAULT '',
  opened_on TEXT NOT NULL DEFAULT '',
  statement_day INTEGER,
  repayment_day INTEGER,
  credit_limit_cents INTEGER,
  counterparty TEXT,
  interest_rate_bp INTEGER,
  interest_start_date TEXT,
  deposit_term_months INTEGER,
  deposit_start_date TEXT,
  reminder_days_before INTEGER,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO accounts_v7 (
  id, name, kind, category, template_type, balance_cents, include_in_net_worth,
  include_in_total_assets, is_selectable, icon, color, note,
  card_number, bank_name, bank_branch, opened_on,
  is_archived, sort_order, created_at, updated_at
)
SELECT
  id, name, kind, category,
  CASE category
    WHEN 'credit' THEN 'credit'
    WHEN 'loan' THEN 'debt'
    WHEN 'investment' THEN 'investment'
    WHEN 'stored' THEN 'stored'
    WHEN 'lent' THEN 'lent'
    ELSE 'funds'
  END,
  balance_cents, include_in_net_worth, include_in_total_assets, is_selectable,
  icon, color, note, card_number, bank_name, bank_branch, opened_on,
  is_archived, sort_order, created_at, updated_at
FROM accounts;

DROP TABLE accounts;
ALTER TABLE accounts_v7 RENAME TO accounts;

UPDATE accounts SET include_in_net_worth = 0 WHERE include_in_total_assets = 0;
`;

/**
 * v8：交易表补齐三类结构化关联，替代靠备注文本维系的弱关联。
 * - fee_of_id：手续费支出指向所属还款记录（存量按备注中的「还款#id」回填，并清掉暴露内部 ID 的备注）；
 * - cycle_statement_date：还款所还账期的出账日（NULL 表示不指定账期）；
 * - counterparty：欠款 / 借出账户转账的对方（空串表示沿用账户默认对方）。
 */
const MIGRATION_V8_SQL = `
ALTER TABLE transactions ADD COLUMN fee_of_id TEXT REFERENCES transactions(id);
ALTER TABLE transactions ADD COLUMN cycle_statement_date TEXT;
ALTER TABLE transactions ADD COLUMN counterparty TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_transactions_fee_of_id
  ON transactions (fee_of_id);

UPDATE transactions SET fee_of_id = (
  SELECT r.id FROM transactions r
  WHERE r.type = 'repayment' AND instr(transactions.note, '还款#' || r.id || '）') > 0
  LIMIT 1
)
WHERE type = 'expense' AND note LIKE '还款手续费%';

UPDATE transactions SET note = '还款手续费' WHERE fee_of_id IS NOT NULL;
`;

/**
 * v9：交易表支持结构化余额调账（type 新增 'adjustment'），使平账、利息入账与建户非零期初余额
 * 全部以单一事实来源落入 transactions 表并与账户余额原子联动：
 * - adjustment_kind：'settle'（平账）| 'interest'（利息入账）| 'opening'（期初余额）；
 * - adjustment_delta_cents：有符号余额变动量（分，非 0，amount_cents = ABS(adjustment_delta_cents)）；
 * - balance_before_cents / balance_after_cents：调账前后账户净余额快照（成对非空时差值恒等于 delta）。
 * 因 SQLite 不支持直接 ALTER 修改 CHECK 约束，需在事务外关闭外键检查后原子重建 transactions 表。
 */
const MIGRATION_V9_REBUILD_SQL = `
CREATE TABLE transactions_v9 (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer', 'refund', 'repayment', 'adjustment')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category_id TEXT REFERENCES categories(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  to_account_id TEXT REFERENCES accounts(id),
  refund_of_id TEXT REFERENCES transactions_v9(id),
  fee_of_id TEXT REFERENCES transactions_v9(id),
  cycle_statement_date TEXT,
  counterparty TEXT NOT NULL DEFAULT '',
  adjustment_kind TEXT CHECK (adjustment_kind IS NULL OR adjustment_kind IN ('settle', 'interest', 'opening')),
  adjustment_delta_cents INTEGER,
  balance_before_cents INTEGER,
  balance_after_cents INTEGER,
  occurred_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (
      type = 'transfer'
      AND category_id IS NULL
      AND to_account_id IS NOT NULL AND to_account_id != account_id
      AND refund_of_id IS NULL
      AND fee_of_id IS NULL
      AND cycle_statement_date IS NULL
      AND adjustment_kind IS NULL
      AND adjustment_delta_cents IS NULL
      AND balance_before_cents IS NULL
      AND balance_after_cents IS NULL
    )
    OR
    (
      type IN ('expense', 'income')
      AND category_id IS NOT NULL
      AND to_account_id IS NULL
      AND refund_of_id IS NULL
      AND (fee_of_id IS NULL OR (type = 'expense' AND fee_of_id != id))
      AND cycle_statement_date IS NULL
      AND adjustment_kind IS NULL
      AND adjustment_delta_cents IS NULL
      AND balance_before_cents IS NULL
      AND balance_after_cents IS NULL
    )
    OR
    (
      type = 'refund'
      AND category_id IS NOT NULL
      AND to_account_id IS NULL
      AND refund_of_id IS NOT NULL AND refund_of_id != id
      AND fee_of_id IS NULL
      AND cycle_statement_date IS NULL
      AND adjustment_kind IS NULL
      AND adjustment_delta_cents IS NULL
      AND balance_before_cents IS NULL
      AND balance_after_cents IS NULL
    )
    OR
    (
      type = 'repayment'
      AND category_id IS NULL
      AND (to_account_id IS NULL OR to_account_id != account_id)
      AND refund_of_id IS NULL
      AND fee_of_id IS NULL
      AND adjustment_kind IS NULL
      AND adjustment_delta_cents IS NULL
      AND balance_before_cents IS NULL
      AND balance_after_cents IS NULL
    )
    OR
    (
      type = 'adjustment'
      AND category_id IS NULL
      AND to_account_id IS NULL
      AND refund_of_id IS NULL
      AND fee_of_id IS NULL
      AND cycle_statement_date IS NULL
      AND adjustment_kind IN ('settle', 'interest', 'opening')
      AND adjustment_delta_cents IS NOT NULL
      AND adjustment_delta_cents != 0
      AND amount_cents = ABS(adjustment_delta_cents)
      AND (balance_before_cents IS NULL) = (balance_after_cents IS NULL)
      AND (balance_before_cents IS NULL OR balance_after_cents - balance_before_cents = adjustment_delta_cents)
    )
  )
);

INSERT INTO transactions_v9 (
  id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
  fee_of_id, cycle_statement_date, counterparty,
  adjustment_kind, adjustment_delta_cents, balance_before_cents, balance_after_cents,
  occurred_on, note, created_at, updated_at
)
SELECT
  id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
  fee_of_id, cycle_statement_date, counterparty,
  NULL, NULL, NULL, NULL,
  occurred_on, note, created_at, updated_at
FROM transactions;

DROP TABLE transactions;
ALTER TABLE transactions_v9 RENAME TO transactions;

CREATE INDEX IF NOT EXISTS idx_transactions_occurred_on
  ON transactions (occurred_on DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_account_id
  ON transactions (account_id);

CREATE INDEX IF NOT EXISTS idx_transactions_to_account_id
  ON transactions (to_account_id);

CREATE INDEX IF NOT EXISTS idx_transactions_category_id
  ON transactions (category_id);

CREATE INDEX IF NOT EXISTS idx_transactions_refund_of_id
  ON transactions (refund_of_id);

CREATE INDEX IF NOT EXISTS idx_transactions_fee_of_id
  ON transactions (fee_of_id);
`;

/**
 * 收支只读视图：先按原单汇总所有退款，再由外层查询按日期、账户或分类筛选。
 * 原表及 amount_cents 始终表示真实资金流。未设置或不识别的偏好按收入处理。
 */
const MIGRATION_V11_SQL = `
CREATE VIEW ledger_transactions AS
SELECT ledger.*,
  CASE WHEN type = 'expense'
    THEN amount_cents - CASE WHEN offset_refunds THEN refunded_cents ELSE 0 END
    ELSE 0 END AS expense_cents,
  CASE WHEN type = 'income' OR (type = 'refund' AND NOT offset_refunds)
    THEN amount_cents ELSE 0 END AS income_cents
FROM (
  SELECT t.*,
    EXISTS (SELECT 1 FROM app_settings WHERE key = 'refund_accounting_mode' AND value = 'offset')
      AS offset_refunds,
    CASE WHEN t.type = 'expense' THEN COALESCE(
      (SELECT SUM(r.amount_cents) FROM transactions r WHERE r.refund_of_id = t.id), 0
    ) ELSE 0 END AS refunded_cents
  FROM transactions t
) ledger;
`;

/**
 * v12：多货币与交易时汇率快照。
 * - accounts.currency：账户资产结算货币（默认 CNY，兼容存量）；
 * - transactions.currency / exchange_rate / base_amount_minor / to_amount_minor：
 *   交易原币、1 原币 = X 基准币的交易时汇率快照、折算基准币金额（最小单位）、跨币种转账/还款对端金额（对端币种最小单位）；
 * - 重建 ledger_transactions 视图：expense_cents / income_cents / refund_cents 改为基准币口径，
 *   并补充 refunded_base_minor（退款折算基准币汇总）；refunded_cents 仍为原币累计退款（用于原币展示与退款上限）。
 */
const MIGRATION_V12_VIEW_SQL = `
DROP VIEW ledger_transactions;
CREATE VIEW ledger_transactions AS
SELECT ledger.*,
  CASE WHEN type = 'expense'
    THEN base_amount_minor - CASE WHEN offset_refunds THEN refunded_base_minor ELSE 0 END
    ELSE 0 END AS expense_cents,
  CASE WHEN type = 'income' OR (type = 'refund' AND NOT offset_refunds)
    THEN base_amount_minor ELSE 0 END AS income_cents
FROM (
  SELECT t.*,
    EXISTS (SELECT 1 FROM app_settings WHERE key = 'refund_accounting_mode' AND value = 'offset')
      AS offset_refunds,
    CASE WHEN t.type = 'expense' THEN COALESCE(
      (SELECT SUM(r.amount_cents) FROM transactions r WHERE r.refund_of_id = t.id), 0
    ) ELSE 0 END AS refunded_cents,
    CASE WHEN t.type = 'expense' THEN COALESCE(
      (SELECT SUM(r.base_amount_minor) FROM transactions r WHERE r.refund_of_id = t.id), 0
    ) ELSE 0 END AS refunded_base_minor
  FROM transactions t
) ledger;
`;

interface MigrationRow {
  version: number;
}

/**
 * 在事务外临时关闭外键约束执行表重建，并在事务提交前运行 PRAGMA foreign_key_check，
 * 若发现外键异常立即抛错回滚事务，避免提交损坏状态。
 */
async function runTableRebuildMigration(
  db: SqlExecutor,
  version: number,
  rebuildSql: string
): Promise<void> {
  await db.exec('PRAGMA foreign_keys = OFF;');
  try {
    await db.withTransaction(async (tx) => {
      await tx.exec(rebuildSql);
      await tx.run(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [version, new Date().toISOString()]
      );
      const fkIssues = await tx.getAll<Record<string, unknown>>('PRAGMA foreign_key_check;');
      if (fkIssues.length > 0) {
        throw new Error(`Schema v${version} 迁移后外键校验失败（${fkIssues.length} 处异常）`);
      }
    });
  } finally {
    await db.exec('PRAGMA foreign_keys = ON;');
  }
}

/**
 * 初始化数据库外键约束并执行版本迁移（幂等）
 */
export async function initializeSchema(db: SqlExecutor): Promise<void> {
  await db.exec('PRAGMA foreign_keys = ON;');
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = await db.getFirst<MigrationRow>(
    'SELECT MAX(version) AS version FROM schema_migrations'
  );
  const currentVersion = applied?.version ?? 0;
  const upgradedFromLegacyV1 = currentVersion > 0 && currentVersion < 2;

  if (currentVersion < 1) {
    await db.withTransaction(async (tx) => {
      await tx.exec(MIGRATION_V1_SQL);
      await tx.run(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [1, new Date().toISOString()]
      );
    });
  }

  if (currentVersion < 2) {
    await db.withTransaction(async (tx) => {
      await tx.exec(MIGRATION_V2_SQL);
      await tx.run(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [2, new Date().toISOString()]
      );
    });
  }

  if (currentVersion < 3) {
    await runTableRebuildMigration(db, 3, MIGRATION_V3_REBUILD_SQL);
  }

  if (currentVersion < 4) {
    await db.withTransaction(async (tx) => {
      await tx.exec(MIGRATION_V4_SQL);
      if (upgradedFromLegacyV1) {
        await tx.run(
          `INSERT INTO app_settings (key, value, updated_at)
           VALUES (?, '1', ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          [LEGACY_V2_BACKFILL_PENDING_KEY, new Date().toISOString()]
        );
      }
      await tx.run(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [4, new Date().toISOString()]
      );
    });
  }

  if (currentVersion < 5) {
    logInfo('db', 'migration_step', '开始数据库迁移', { from: currentVersion, target: 5 });
    await db.withTransaction(async (tx) => {
      await tx.exec(MIGRATION_V5_SQL);
      await tx.run(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [5, new Date().toISOString()]
      );
    });
  }

  if (currentVersion < 6) {
    logInfo('db', 'migration_step', '开始数据库迁移', { from: currentVersion, target: 6 });
    await runTableRebuildMigration(db, 6, MIGRATION_V6_REBUILD_SQL);
  }

  if (currentVersion < 7) {
    logInfo('db', 'migration_step', '开始数据库迁移', { from: currentVersion, target: 7 });
    await runTableRebuildMigration(db, 7, MIGRATION_V7_REBUILD_SQL);
  }

  if (currentVersion < 8) {
    logInfo('db', 'migration_step', '开始数据库迁移', { from: currentVersion, target: 8 });
    await db.withTransaction(async (tx) => {
      await tx.exec(MIGRATION_V8_SQL);
      await tx.run(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [8, new Date().toISOString()]
      );
    });
  }

  if (currentVersion < 9) {
    logInfo('db', 'migration_step', '开始数据库迁移', { from: currentVersion, target: 9 });
    await runTableRebuildMigration(db, 9, MIGRATION_V9_REBUILD_SQL);
  }

  if (currentVersion < 10) {
    logInfo('db', 'migration_step', '开始数据库迁移', { from: currentVersion, target: 10 });
    await db.withTransaction(async (tx) => {
      const accountColumns = await tx.getAll<{ name: string }>('PRAGMA table_info(accounts);');
      if (!accountColumns.some((col) => col.name === 'statement_day_rule')) {
        await tx.exec(
          "ALTER TABLE accounts ADD COLUMN statement_day_rule TEXT NOT NULL DEFAULT 'next' CHECK (statement_day_rule IN ('next', 'current'));"
        );
      }
      await tx.run(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [10, new Date().toISOString()]
      );
    });
  }

  if (currentVersion < 11) {
    logInfo('db', 'migration_step', '开始数据库迁移', { from: currentVersion, target: 11 });
    await db.withTransaction(async (tx) => {
      await tx.exec(MIGRATION_V11_SQL);
      await tx.run(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [11, new Date().toISOString()]
      );
    });
  }

  if (currentVersion < 12) {
    logInfo('db', 'migration_step', '开始数据库迁移', { from: currentVersion, target: 12 });
    await db.withTransaction(async (tx) => {
      const accountColumns = await tx.getAll<{ name: string }>('PRAGMA table_info(accounts);');
      if (!accountColumns.some((col) => col.name === 'currency')) {
        await tx.exec("ALTER TABLE accounts ADD COLUMN currency TEXT NOT NULL DEFAULT 'CNY';");
      }
      const txColumns = await tx.getAll<{ name: string }>('PRAGMA table_info(transactions);');
      const txColumnNames = new Set(txColumns.map((col) => col.name));
      if (!txColumnNames.has('currency')) {
        await tx.exec("ALTER TABLE transactions ADD COLUMN currency TEXT NOT NULL DEFAULT 'CNY';");
      }
      if (!txColumnNames.has('exchange_rate')) {
        await tx.exec('ALTER TABLE transactions ADD COLUMN exchange_rate REAL NOT NULL DEFAULT 1;');
      }
      if (!txColumnNames.has('base_amount_minor')) {
        await tx.exec(
          'ALTER TABLE transactions ADD COLUMN base_amount_minor INTEGER NOT NULL DEFAULT 0;'
        );
        await tx.exec('UPDATE transactions SET base_amount_minor = amount_cents;');
      }
      if (!txColumnNames.has('to_amount_minor')) {
        await tx.exec('ALTER TABLE transactions ADD COLUMN to_amount_minor INTEGER;');
      }
      await tx.exec(MIGRATION_V12_VIEW_SQL);
      await tx.run(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [12, new Date().toISOString()]
      );
    });
  }

  logInfo('db', 'schema_ready', '数据库 Schema 初始化完成', {
    previousVersion: currentVersion,
    currentVersion: CURRENT_SCHEMA_VERSION,
    upgradedFromLegacyV1,
  });
}
