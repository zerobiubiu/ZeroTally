import type { SqlExecutor } from '../../../db/types';
import { createNodeTestDatabase } from '../../../db/node-test-client';
import { initializeSchema } from '../../../db/schema';
import { seedDefaultData } from '../../../db/seed';
import { adjustAccountBalance } from '../../accounts/service';

/** 事务服务集成测试夹具：内存 SQLite + 默认种子数据 + 多账户与初始余额 */
export async function createTransactionsTestContext(): Promise<{
  db: SqlExecutor;
  close: () => void;
}> {
  const conn = createNodeTestDatabase(':memory:');
  const db = conn.db;
  await initializeSchema(db);
  await seedDefaultData(db);

  // 为多账户事务、转账与记忆测试准备银行卡、微信、支付宝、现金与信用卡测试账户
  const now = new Date().toISOString();
  const extraAccounts = [
    ['acc_wechat', '微信零钱', 'asset', 'digital', 0, 1, 'chatbubble-ellipses-outline', '#059669', 15],
    ['acc_alipay', '支付宝', 'asset', 'digital', 0, 1, 'phone-portrait-outline', '#0284C7', 20],
    ['acc_bank', '银行储蓄卡', 'asset', 'bank', 0, 1, 'card-outline', '#0F766E', 30],
    ['acc_cash', '现金', 'asset', 'cash', 0, 1, 'cash-outline', '#D97706', 40],
    ['acc_credit', '信用卡', 'liability', 'credit', 0, 1, 'card-outline', '#E11D48', 50],
  ] as const;
  for (const [id, name, kind, category, bal, include, icon, color, sortOrder] of extraAccounts) {
    await db.run(
      `INSERT INTO accounts (
        id, name, kind, category, balance_cents, include_in_net_worth,
        icon, color, note, is_archived, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, ?, ?)`,
      [id, name, kind, category, bal, include, icon, color, sortOrder, now, now]
    );
  }

  // 预设初始余额：银行卡 10,000 元，微信 500 元，信用卡欠款 0 元
  await adjustAccountBalance(db, 'acc_bank', 1_000_000);
  await adjustAccountBalance(db, 'acc_wechat', 50_000);
  return { db, close: conn.close };
}