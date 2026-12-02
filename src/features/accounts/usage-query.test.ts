import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { createAccount } from './service';
import { countAccountUsage } from './usage-query';
import { insertTransactionRow } from '../transactions/repository';
import {
  createRepaymentTransaction,
  createTransaction,
  settleAccountBalance,
} from '../transactions/service';

describe('accounts 记账常用度聚合（真实 SQLite 只读）', () => {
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

  it('收支计单端、转账与还款计两端，窗口外流水不计入', async () => {
    const bank = await createAccount(db, {
      name: '招商卡',
      category: 'bank',
      initialBalanceCents: 100000,
      icon: 'card-outline',
      color: '#0284C7',
    });
    const credit = await createAccount(db, {
      name: '信用卡',
      category: 'credit',
      initialBalanceCents: 0,
      icon: 'card-outline',
      color: '#E11D48',
    });

    // 窗口内：钱包支出 2 笔 + 收入 1 笔；钱包 → 招商卡转账 1 笔（两端各计 1）
    await createTransaction(db, {
      type: 'expense',
      amountCents: 1000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wallet',
      toAccountId: null,
      occurredOn: '2026-11-20',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 2000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wallet',
      toAccountId: null,
      occurredOn: '2026-11-21',
    });
    await createTransaction(db, {
      type: 'income',
      amountCents: 500000,
      categoryId: 'cat_inc_salary',
      accountId: 'acc_wallet',
      toAccountId: null,
      occurredOn: '2026-11-22',
    });
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 10000,
      categoryId: null,
      accountId: 'acc_wallet',
      toAccountId: bank.id,
      occurredOn: '2026-11-23',
    });
    // 信用卡支出 1 笔 + 招商卡还款 1 笔（两端各计 1）
    await createTransaction(db, {
      type: 'expense',
      amountCents: 8000,
      categoryId: 'cat_exp_shopping',
      accountId: credit.id,
      toAccountId: null,
      occurredOn: '2026-11-24',
    });
    await createRepaymentTransaction(db, {
      liabilityAccountId: credit.id,
      sourceAccountId: bank.id,
      amountCents: 8000,
      occurredOn: '2026-11-25',
    });
    // 窗口外（早于 since）不计入
    await createTransaction(db, {
      type: 'expense',
      amountCents: 500,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wallet',
      toAccountId: null,
      occurredOn: '2026-01-01',
    });

    const counts = await countAccountUsage(db, '2026-09-01');
    expect(counts['acc_wallet']).toBe(4);
    expect(counts[bank.id]).toBe(2);
    expect(counts[credit.id]).toBe(2);
  });

  it('无流水时返回空映射，默认平账与遗留调账记录不计入记账常用度', async () => {
    expect(await countAccountUsage(db, '2026-09-01')).toEqual({});

    const account = await createAccount(db, {
      name: '新卡',
      templateType: 'funds',
      category: 'bank',
      initialBalanceCents: 50000,
      icon: 'card-outline',
      color: '#0284C7',
    });
    await settleAccountBalance(db, account.id, 60000);
    const now = new Date().toISOString();
    await insertTransactionRow(db, {
      id: 'tx_adj_legacy',
      type: 'adjustment',
      amountCents: 10000,
      categoryId: null,
      accountId: account.id,
      toAccountId: null,
      refundOfId: null,
      feeOfId: null,
      cycleStatementDate: null,
      counterparty: '',
      adjustmentKind: 'settle',
      adjustmentDeltaCents: 10000,
      balanceBeforeCents: 50000,
      balanceAfterCents: 60000,
      occurredOn: '2026-11-26',
      note: '',
      createdAt: now,
      updatedAt: now,
    });
    expect(await countAccountUsage(db, '2026-09-01')).toEqual({});
  });
});