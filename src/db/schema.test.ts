import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from './node-test-client';
import { CURRENT_SCHEMA_VERSION, initializeSchema } from './schema';
import {
  CATEGORIES_SEEDED_SETTING_KEY,
  CURRENT_CATEGORY_SEED_VERSION,
  DEFAULT_WALLET_ACCOUNT_ID,
  getDatabaseStats,
  resetDatabase,
  seedDefaultData,
} from './seed';
import type { SqlExecutor } from './types';

describe('db Schema 迁移与种子数据', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    close();
  });

  it('幂等执行 Schema 迁移与默认种子写入（仅含唯一钱包账户 ¥0.00）', async () => {
    await initializeSchema(db);
    await seedDefaultData(db);

    const versionRow = await db.getFirst<{ version: number }>(
      'SELECT MAX(version) AS version FROM schema_migrations'
    );
    expect(versionRow?.version).toBe(CURRENT_SCHEMA_VERSION);

    const stats = await getDatabaseStats(db);
    expect(stats.activeAccountCount).toBe(1);
    expect(stats.activeCategoryCount).toBe(99);
    expect(stats.transactionCount).toBe(0);

    const wallet = await db.getFirst<{ id: string; name: string; balance_cents: number }>(
      'SELECT id, name, balance_cents FROM accounts WHERE id = ?',
      [DEFAULT_WALLET_ACCOUNT_ID]
    );
    expect(wallet).toEqual({
      id: DEFAULT_WALLET_ACCOUNT_ID,
      name: '钱包',
      balance_cents: 0,
    });
  });

  it('数据库层 CHECK 约束拒绝非正金额与自转账', async () => {
    const now = new Date().toISOString();

    await expect(
      db.run(
        `INSERT INTO transactions (
          id, type, amount_cents, category_id, account_id, to_account_id,
          occurred_on, note, created_at, updated_at
        ) VALUES (?, 'expense', 0, 'cat_exp_food', ?, NULL, '2026-11-25', '', ?, ?)`,
        ['tx_invalid_zero', DEFAULT_WALLET_ACCOUNT_ID, now, now]
      )
    ).rejects.toThrow();

    await expect(
      db.run(
        `INSERT INTO transactions (
          id, type, amount_cents, category_id, account_id, to_account_id,
          occurred_on, note, created_at, updated_at
        ) VALUES (?, 'transfer', 1000, NULL, ?, ?, '2026-11-25', '', ?, ?)`,
        ['tx_invalid_self', DEFAULT_WALLET_ACCOUNT_ID, DEFAULT_WALLET_ACCOUNT_ID, now, now]
      )
    ).rejects.toThrow();
  });

  it('resetDatabase 清空交易与快捷模板，并恢复唯一默认钱包（余额 0）和默认分类', async () => {
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO transactions (
        id, type, amount_cents, category_id, account_id, to_account_id,
        occurred_on, note, created_at, updated_at
      ) VALUES ('tx_1', 'expense', 2500, 'cat_exp_food', ?, NULL, '2026-11-25', '午餐', ?, ?)`,
      [DEFAULT_WALLET_ACCOUNT_ID, now, now]
    );
    await db.run(
      `INSERT INTO quick_templates (
        id, name, type, amount_cents, category_id, account_id, note, sort_order, created_at, updated_at
      ) VALUES ('qtp_1', '午餐', 'expense', 2500, 'cat_exp_food', ?, '', 10, ?, ?)`,
      [DEFAULT_WALLET_ACCOUNT_ID, now, now]
    );
    await db.run('UPDATE accounts SET balance_cents = 9900 WHERE id = ?', [
      DEFAULT_WALLET_ACCOUNT_ID,
    ]);

    const before = await getDatabaseStats(db);
    expect(before.transactionCount).toBe(1);

    await resetDatabase(db);

    const after = await getDatabaseStats(db);
    expect(after.transactionCount).toBe(0);
    expect(after.activeAccountCount).toBe(1);
    expect(after.activeCategoryCount).toBe(99);

    const wallet = await db.getFirst<{ name: string; balance_cents: number }>(
      'SELECT name, balance_cents FROM accounts WHERE id = ?',
      [DEFAULT_WALLET_ACCOUNT_ID]
    );
    expect(wallet).toEqual({ name: '钱包', balance_cents: 0 });

    const quickCount = await db.getFirst<{ count: number }>(
      'SELECT COUNT(*) AS count FROM quick_templates'
    );
    expect(quickCount?.count).toBe(0);
  });

  it('回归测试：删除默认一级与二级分类后模拟冷启动重复执行 seedDefaultData，绝不恢复已删除分类', async () => {
    // 删除一个默认二级分类与一个默认一级分类树
    await db.run('DELETE FROM categories WHERE id = ?', ['cat_exp_food_dinner']);
    await db.run('DELETE FROM categories WHERE parent_id = ?', ['cat_exp_entertainment']);
    await db.run('DELETE FROM categories WHERE id = ?', ['cat_exp_entertainment']);

    const countBeforeRestart = await db.getFirst<{ count: number }>(
      'SELECT COUNT(*) AS count FROM categories'
    );
    expect(countBeforeRestart?.count).toBe(99 - 1 - 5);

    // 模拟冷启动：重新跑 initializeSchema + seedDefaultData
    await initializeSchema(db);
    await seedDefaultData(db);

    const breakfast = await db.getFirst<{ id: string }>(
      'SELECT id FROM categories WHERE id = ?',
      ['cat_exp_food_dinner']
    );
    const entertainment = await db.getFirst<{ id: string }>(
      'SELECT id FROM categories WHERE id = ?',
      ['cat_exp_entertainment']
    );
    const countAfterRestart = await db.getFirst<{ count: number }>(
      'SELECT COUNT(*) AS count FROM categories'
    );

    expect(breakfast).toBeNull();
    expect(entertainment).toBeNull();
    expect(countAfterRestart?.count).toBe(countBeforeRestart?.count);

    // 模拟老版本（v2.0.0，尚无 categories_seeded_version 键但已有分类）覆盖升级：同样绝不复活已删默认分类
    await db.run('DELETE FROM app_settings WHERE key = ?', [CATEGORIES_SEEDED_SETTING_KEY]);
    await seedDefaultData(db);

    const afterUpgradeCount = await db.getFirst<{ count: number }>(
      'SELECT COUNT(*) AS count FROM categories'
    );
    const seededMark = await db.getFirst<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      [CATEGORIES_SEEDED_SETTING_KEY]
    );
    expect(afterUpgradeCount?.count).toBe(countBeforeRestart?.count);
    expect(seededMark?.value).toBe(CURRENT_CATEGORY_SEED_VERSION);
  });
});

describe('db 历史版本增量迁移', () => {
  it('v1 → v5 升级：保留旧分类 ID、补齐二级分类、v4 新表与 v5 账户开关及卡信息列', async () => {
    const conn = createNodeTestDatabase(':memory:');
    const legacy = conn.db;
    try {
      const now = new Date().toISOString();
      await legacy.exec(`
        CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL);
        INSERT INTO schema_migrations (version, applied_at) VALUES (1, '${now}');
        CREATE TABLE categories (
          id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
          icon TEXT NOT NULL, color TEXT NOT NULL,
          is_system INTEGER NOT NULL DEFAULT 0, is_archived INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
        );
        CREATE TABLE accounts (
          id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL,
          balance_cents INTEGER NOT NULL DEFAULT 0, include_in_net_worth INTEGER NOT NULL DEFAULT 1,
          icon TEXT NOT NULL, color TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
          is_archived INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE transactions (
          id TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, amount_cents INTEGER NOT NULL,
          category_id TEXT, account_id TEXT NOT NULL, to_account_id TEXT,
          occurred_on TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        INSERT INTO categories VALUES ('cat_exp_food', '吃饭', 'expense', 'restaurant-outline', '#D97706', 1, 0, 10, '${now}');
        INSERT INTO categories VALUES ('cat_exp_social', '人情往来', 'expense', 'gift-outline', '#C25A00', 1, 1, 100, '${now}');
      `);

      await initializeSchema(legacy);
      await seedDefaultData(legacy);

      const food = await legacy.getFirst<{ name: string; parent_id: string | null }>(
        'SELECT name, parent_id FROM categories WHERE id = ?',
        ['cat_exp_food']
      );
      expect(food).toEqual({ name: '吃饭', parent_id: null });

      const lunch = await legacy.getFirst<{ parent_id: string; is_archived: number }>(
        'SELECT parent_id, is_archived FROM categories WHERE id = ?',
        ['cat_exp_food_lunch']
      );
      expect(lunch).toEqual({ parent_id: 'cat_exp_food', is_archived: 0 });

      const socialChild = await legacy.getFirst<{ is_archived: number }>(
        'SELECT is_archived FROM categories WHERE id = ?',
        ['cat_exp_social_gift']
      );
      expect(socialChild?.is_archived).toBe(1);

      const tables = await legacy.getAll<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('app_settings', 'quick_templates')`
      );
      expect(tables.map((t) => t.name).sort()).toEqual(['app_settings', 'quick_templates']);
    } finally {
      conn.close();
    }
  });

  it('v2 → v5 升级保留历史交易与老账户，v5 开关继承旧净资产品径且卡信息默认空', async () => {
    const conn = createNodeTestDatabase(':memory:');
    const legacy = conn.db;
    try {
      const now = new Date().toISOString();
      await legacy.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL);
        INSERT INTO schema_migrations VALUES (1, '${now}'), (2, '${now}');
        CREATE TABLE accounts (
          id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL,
          balance_cents INTEGER NOT NULL DEFAULT 0, include_in_net_worth INTEGER NOT NULL DEFAULT 1,
          icon TEXT NOT NULL, color TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
          is_archived INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE categories (
          id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
          icon TEXT NOT NULL, color TEXT NOT NULL, parent_id TEXT REFERENCES categories(id),
          is_system INTEGER NOT NULL DEFAULT 0, is_archived INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
        );
        CREATE TABLE transactions (
          id TEXT PRIMARY KEY NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer')),
          amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
          category_id TEXT REFERENCES categories(id),
          account_id TEXT NOT NULL REFERENCES accounts(id),
          to_account_id TEXT REFERENCES accounts(id),
          occurred_on TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        INSERT INTO accounts VALUES ('acc_wechat', '微信零钱', 'asset', 'digital', 5000, 1, 'wallet-outline', '#059669', '', 0, 10, '${now}', '${now}');
        INSERT INTO accounts VALUES ('acc_old_credit', '旧信用卡', 'asset', 'credit', -2000, 1, 'card-outline', '#E11D48', '', 0, 20, '${now}', '${now}');
        INSERT INTO categories VALUES ('cat_exp_food', '餐饮美食', 'expense', 'restaurant-outline', '#D97706', NULL, 1, 0, 10, '${now}');
        INSERT INTO transactions VALUES ('tx_old', 'expense', 5000, 'cat_exp_food', 'acc_wechat', NULL, '2026-11-20', '旧账目', '${now}', '${now}');
      `);

      await initializeSchema(legacy);
      await seedDefaultData(legacy);

      // 老用户覆盖升级保留既有账户，不强行覆盖；旧「性质与类型不一致」账户按类型归一
      const accRows = await legacy.getAll<{ id: string; kind: string }>('SELECT id, kind FROM accounts ORDER BY sort_order');
      expect(accRows).toEqual([
        { id: 'acc_wechat', kind: 'asset' },
        { id: 'acc_old_credit', kind: 'liability' },
      ]);

      const oldTx = await legacy.getFirst<{ id: string; refund_of_id: string | null }>(
        'SELECT id, refund_of_id FROM transactions WHERE id = ?',
        ['tx_old']
      );
      expect(oldTx).toEqual({ id: 'tx_old', refund_of_id: null });

      // 无 refund_of_id 的退款被 CHECK 约束拒绝
      await expect(
        legacy.run(
          `INSERT INTO transactions (
            id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
            occurred_on, note, created_at, updated_at
          ) VALUES ('tx_bad_ref', 'refund', 1000, 'cat_exp_food', 'acc_wechat', NULL, NULL, '2026-11-21', '', ?, ?)`,
          [now, now]
        )
      ).rejects.toThrow();

      // 合法关联退款写入成功
      await legacy.run(
        `INSERT INTO transactions (
          id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
          occurred_on, note, created_at, updated_at
        ) VALUES ('tx_ok_ref', 'refund', 2000, 'cat_exp_food', 'acc_wechat', NULL, 'tx_old', '2026-11-21', '部分退款', ?, ?)`,
        [now, now]
      );

      // app_settings 与 quick_templates 已可用
      await legacy.run(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('theme_preference', 'dark', ?)`,
        [now]
      );

      // v5：老账户总资产开关继承 include_in_net_worth，可选默认开启，卡信息为空
      const accFlags = await legacy.getFirst<{
        include_in_total_assets: number;
        is_selectable: number;
        card_number: string;
        opened_on: string;
      }>(
        'SELECT include_in_total_assets, is_selectable, card_number, opened_on FROM accounts WHERE id = ?',
        ['acc_wechat']
      );
      expect(accFlags).toEqual({
        include_in_total_assets: 1,
        is_selectable: 1,
        card_number: '',
        opened_on: '',
      });

      // v6：支持负债还款（可选付款资产账户与无账户直接还款），拒绝带分类或自引用还款
      await legacy.run(
        `INSERT INTO transactions (
          id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
          occurred_on, note, created_at, updated_at
        ) VALUES ('tx_rep_asset', 'repayment', 1000, NULL, 'acc_old_credit', 'acc_wechat', NULL, '2026-11-22', '储蓄卡还款', ?, ?)`,
        [now, now]
      );
      await legacy.run(
        `INSERT INTO transactions (
          id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
          occurred_on, note, created_at, updated_at
        ) VALUES ('tx_rep_direct', 'repayment', 500, NULL, 'acc_old_credit', NULL, NULL, '2026-11-23', '无账户直接还款', ?, ?)`,
        [now, now]
      );
      await expect(
        legacy.run(
          `INSERT INTO transactions (
            id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
            occurred_on, note, created_at, updated_at
          ) VALUES ('tx_rep_bad_cat', 'repayment', 500, 'cat_exp_food', 'acc_old_credit', NULL, NULL, '2026-11-23', '', ?, ?)`,
          [now, now]
        )
      ).rejects.toThrow();
      await expect(
        legacy.run(
          `INSERT INTO transactions (
            id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
            occurred_on, note, created_at, updated_at
          ) VALUES ('tx_rep_bad_self', 'repayment', 500, NULL, 'acc_old_credit', 'acc_old_credit', NULL, '2026-11-23', '', ?, ?)`,
          [now, now]
        )
      ).rejects.toThrow();

      const fkIssues = await legacy.getAll('PRAGMA foreign_key_check;');
      expect(fkIssues).toHaveLength(0);

      // v7：模板类型按存量子类型回填（credit→credit、其余→funds），新字段默认 NULL
      const templates = await legacy.getAll<{ id: string; template_type: string }>(
        'SELECT id, template_type FROM accounts ORDER BY sort_order'
      );
      expect(templates).toEqual([
        { id: 'acc_wechat', template_type: 'funds' },
        { id: 'acc_old_credit', template_type: 'credit' },
      ]);
      const newCols = await legacy.getFirst<{
        statement_day: number | null;
        repayment_day: number | null;
        credit_limit_cents: number | null;
        counterparty: string | null;
        interest_rate_bp: number | null;
        interest_start_date: string | null;
        deposit_term_months: number | null;
        deposit_start_date: string | null;
        reminder_days_before: number | null;
      }>(
        `SELECT statement_day, repayment_day, credit_limit_cents, counterparty,
                interest_rate_bp, interest_start_date, deposit_term_months, deposit_start_date,
                reminder_days_before
         FROM accounts WHERE id = ?`,
        ['acc_wechat']
      );
      expect(newCols).toEqual({
        statement_day: null,
        repayment_day: null,
        credit_limit_cents: null,
        counterparty: null,
        interest_rate_bp: null,
        interest_start_date: null,
        deposit_term_months: null,
        deposit_start_date: null,
        reminder_days_before: null,
      });
      // v7：category CHECK 扩容接受 stored / lent；template_type CHECK 拒绝非法值
      await legacy.run(
        `INSERT INTO accounts (id, name, kind, category, template_type, balance_cents, include_in_net_worth, icon, color, note, is_archived, sort_order, created_at, updated_at)
         VALUES ('acc_lent_new', '借出', 'asset', 'lent', 'lent', 0, 1, 'hand-left-outline', '#0284C7', '', 0, 30, ?, ?)`,
        [now, now]
      );
      await expect(
        legacy.run(
          `INSERT INTO accounts (id, name, kind, category, template_type, balance_cents, include_in_net_worth, icon, color, note, is_archived, sort_order, created_at, updated_at)
           VALUES ('acc_bad_tpl', '坏模板', 'asset', 'cash', 'bogus', 0, 1, 'cash-outline', '#059669', '', 0, 40, ?, ?)`,
          [now, now]
        )
      ).rejects.toThrow();
      // 重建后 transactions 外键仍指向 accounts（历史交易完整保留）
      const oldTxAfterV7 = await legacy.getFirst<{ id: string }>(
        'SELECT id FROM transactions WHERE id = ?',
        ['tx_old']
      );
      expect(oldTxAfterV7).toEqual({ id: 'tx_old' });
    } finally {
      conn.close();
    }
  });

  it('v6 → v7 升级：loan 存量回填 debt 模板，investment 回填 investment，三开关层级归一', async () => {
    const conn = createNodeTestDatabase(':memory:');
    const legacy = conn.db;
    try {
      const now = new Date().toISOString();
      // 直接以当前 Schema 建库后回退 transactions 表结构与版本标记模拟 v6 存量
      await initializeSchema(legacy);
      await legacy.run(
        `INSERT INTO accounts (id, name, kind, category, template_type, balance_cents, include_in_net_worth, include_in_total_assets, icon, color, note, is_archived, sort_order, created_at, updated_at)
         VALUES ('acc_loan_old', '旧借款', 'liability', 'loan', 'funds', -100000, 1, 0, 'receipt-outline', '#C25A00', '', 0, 10, ?, ?)`,
        [now, now]
      );
      await legacy.run('DELETE FROM schema_migrations WHERE version >= 7');
      await legacy.exec('PRAGMA foreign_keys = OFF;');
      await legacy.exec(`
        DROP VIEW ledger_transactions;
        DROP TABLE transactions;
        CREATE TABLE transactions (
          id TEXT PRIMARY KEY NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer', 'refund', 'repayment')),
          amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
          category_id TEXT REFERENCES categories(id),
          account_id TEXT NOT NULL REFERENCES accounts(id),
          to_account_id TEXT REFERENCES accounts(id),
          refund_of_id TEXT REFERENCES transactions(id),
          occurred_on TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      await legacy.exec('PRAGMA foreign_keys = ON;');
      await legacy.run('UPDATE accounts SET template_type = ? WHERE id = ?', ['funds', 'acc_loan_old']);
      // v7 重建按 category 回填：loan → debt，并继续平滑升至当前最新版
      await initializeSchema(legacy);
      const loan = await legacy.getFirst<{ template_type: string; include_in_net_worth: number }>(
        'SELECT template_type, include_in_net_worth FROM accounts WHERE id = ?',
        ['acc_loan_old']
      );
      expect(loan).toEqual({ template_type: 'debt', include_in_net_worth: 0 });
      const versionRow = await legacy.getFirst<{ version: number }>(
        'SELECT MAX(version) AS version FROM schema_migrations'
      );
      expect(versionRow?.version).toBe(CURRENT_SCHEMA_VERSION);
    } finally {
      conn.close();
    }
  });

  it('v7 → v8 → v9 → v10 升级：手续费回填关联、扩容 adjustment 调账约束与信用出账日规则列', async () => {
    const conn = createNodeTestDatabase(':memory:');
    const legacy = conn.db;
    try {
      const now = new Date().toISOString();
      await initializeSchema(legacy);
      await legacy.exec('PRAGMA foreign_keys = OFF;');
      await legacy.exec(`
        DROP VIEW ledger_transactions;
        DROP TABLE transactions;
        CREATE TABLE transactions (
          id TEXT PRIMARY KEY NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer', 'refund', 'repayment')),
          amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
          category_id TEXT REFERENCES categories(id),
          account_id TEXT NOT NULL REFERENCES accounts(id),
          to_account_id TEXT REFERENCES accounts(id),
          refund_of_id TEXT REFERENCES transactions(id),
          occurred_on TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        DELETE FROM schema_migrations WHERE version >= 8;
      `);
      await legacy.exec('PRAGMA foreign_keys = ON;');
      for (const [id, kind, category, template] of [
        ['acc_c', 'liability', 'credit', 'credit'],
        ['acc_b', 'asset', 'bank', 'funds'],
      ]) {
        await legacy.run(
          `INSERT INTO accounts (id, name, kind, category, template_type, icon, color, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'card-outline', '#017853', ?, ?)`,
          [id!, id!, kind!, category!, template!, now, now]
        );
      }
      await legacy.run(
        `INSERT INTO categories (id, name, type, icon, color, created_at) VALUES ('cat', '其他', 'expense', 'x', '#017853', ?)`,
        [now]
      );
      const insert = (id: string, type: string, account: string, to: string | null, cat: string | null, note: string) =>
        legacy.run(
          `INSERT INTO transactions (id, type, amount_cents, category_id, account_id, to_account_id, occurred_on, note, created_at, updated_at)
           VALUES (?, ?, 100, ?, ?, ?, '2026-11-20', ?, ?, ?)`,
          [id, type, cat, account, to, note, now, now]
        );
      await insert('tx_1', 'repayment', 'acc_c', 'acc_b', null, '');
      await insert('tx_12', 'repayment', 'acc_c', 'acc_b', null, '');
      await insert('fee', 'expense', 'acc_b', null, 'cat', '还款手续费 1.00（还款#tx_12）');
      await insert('plain', 'expense', 'acc_b', null, 'cat', '还款手续费 手工记的');

      await initializeSchema(legacy);
      const rows = await legacy.getAll(
        'SELECT id, fee_of_id, note, counterparty, adjustment_kind, adjustment_delta_cents FROM transactions WHERE type = ? ORDER BY id',
        ['expense']
      );
      expect(rows).toEqual([
        {
          id: 'fee',
          fee_of_id: 'tx_12',
          note: '还款手续费',
          counterparty: '',
          adjustment_kind: null,
          adjustment_delta_cents: null,
        },
        {
          id: 'plain',
          fee_of_id: null,
          note: '还款手续费 手工记的',
          counterparty: '',
          adjustment_kind: null,
          adjustment_delta_cents: null,
        },
      ]);

      // v9 合法 adjustment 写入通过
      await legacy.run(
        `INSERT INTO transactions (
           id, type, amount_cents, category_id, account_id, to_account_id, refund_of_id,
           fee_of_id, cycle_statement_date, counterparty,
           adjustment_kind, adjustment_delta_cents, balance_before_cents, balance_after_cents,
           occurred_on, note, created_at, updated_at
         ) VALUES ('tx_adj_ok', 'adjustment', 500, NULL, 'acc_b', NULL, NULL, NULL, NULL, '', 'settle', -500, 1000, 500, '2026-12-01', '', ?, ?)`,
        [now, now]
      );

      // 非法 adjustment（差额绝对值不等于 amount_cents / 前后余额差不等 delta / 携带分类）被 CHECK 拦截
      await expect(
        legacy.run(
          `INSERT INTO transactions (
             id, type, amount_cents, category_id, account_id,
             adjustment_kind, adjustment_delta_cents, balance_before_cents, balance_after_cents,
             occurred_on, note, created_at, updated_at
           ) VALUES ('tx_adj_bad1', 'adjustment', 500, NULL, 'acc_b', 'settle', 400, 0, 400, '2026-12-01', '', ?, ?)`,
          [now, now]
        )
      ).rejects.toThrow();

      await expect(
        legacy.run(
          `INSERT INTO transactions (
             id, type, amount_cents, category_id, account_id,
             adjustment_kind, adjustment_delta_cents, balance_before_cents, balance_after_cents,
             occurred_on, note, created_at, updated_at
           ) VALUES ('tx_adj_bad2', 'adjustment', 500, NULL, 'acc_b', 'opening', 500, 100, 500, '2026-12-01', '', ?, ?)`,
          [now, now]
        )
      ).rejects.toThrow();

      await expect(
        legacy.run(
          `INSERT INTO transactions (
             id, type, amount_cents, category_id, account_id,
             adjustment_kind, adjustment_delta_cents, balance_before_cents, balance_after_cents,
             occurred_on, note, created_at, updated_at
           ) VALUES ('tx_adj_bad3', 'adjustment', 500, 'cat', 'acc_b', 'interest', 500, 0, 500, '2026-12-01', '', ?, ?)`,
          [now, now]
        )
      ).rejects.toThrow();

      const fkIssues = await legacy.getAll('PRAGMA foreign_key_check;');
      expect(fkIssues).toHaveLength(0);

      // v10：accounts 表新增 statement_day_rule 列，老账户自动默认 'next' 且 CHECK 拦截非法值
      const accRule = await legacy.getFirst<{ statement_day_rule: string }>(
        'SELECT statement_day_rule FROM accounts WHERE id = ?',
        ['acc_b']
      );
      expect(accRule?.statement_day_rule).toBe('next');
      await legacy.run("UPDATE accounts SET statement_day_rule = 'current' WHERE id = ?", ['acc_b']);
      await expect(
        legacy.run("UPDATE accounts SET statement_day_rule = 'invalid' WHERE id = ?", ['acc_b'])
      ).rejects.toThrow();
    } finally {
      conn.close();
    }
  });
});
