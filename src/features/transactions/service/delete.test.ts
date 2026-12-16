import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlExecutor } from '../../../db/types';
import { getAccountById } from '../../accounts/service';
import {
  getReimbursementOverview,
  markExpenseForReimbursement,
  settleReimbursement,
} from '../../reimbursement/service';
import {
  countAccountTransactions,
  createRefundTransaction,
  createTransaction,
  deleteAccountWithTransactions,
  deleteTransaction,
  listAccountTransactions,
  restoreTransaction,
} from '../service';
import { createTransactionsTestContext } from './test-helpers';

describe('transactions 删除账目与账户集成测试（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = await createTransactionsTestContext();
    db = conn.db;
    close = conn.close;
  });

  afterEach(() => {
    close();
  });

  it('普通单笔删除后可按原快照恢复，保留原 ID 并重放余额增量', async () => {
    const before = await getAccountById(db, 'acc_wechat');
    const created = await createTransaction(db, {
      type: 'expense',
      amountCents: 3_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-21',
      note: '午餐',
    });
    const afterCreate = await getAccountById(db, 'acc_wechat');
    expect(afterCreate?.balanceCents).toBe((before?.balanceCents ?? 0) - 3_000);

    await deleteTransaction(db, created.id);
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(before?.balanceCents);
    expect(await listAccountTransactions(db, 'acc_wechat')).toHaveLength(0);

    const restored = await restoreTransaction(db, created);
    expect(restored.id).toBe(created.id);
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(afterCreate?.balanceCents);
    expect(await listAccountTransactions(db, 'acc_wechat')).toHaveLength(1);
  });

  it('删除账户连带清除全部关联流水并回滚对手方余额，不可选账户拒绝新账目', async () => {
    // 银行卡 -> 微信转账 200 元；微信支出 30 元后退款 10 元到银行卡
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 20_000,
      categoryId: null,
      accountId: 'acc_bank',
      toAccountId: 'acc_wechat',
      occurredOn: '2026-11-20',
    });
    const expense = await createTransaction(db, {
      type: 'expense',
      amountCents: 3_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-21',
    });
    await createRefundTransaction(db, {
      originalTransactionId: expense.id,
      amountCents: 1_000,
      accountId: 'acc_bank',
      occurredOn: '2026-11-22',
    });

    const bankBefore = await getAccountById(db, 'acc_bank');
    // 10000 - 200 + 10 = 9810 元
    expect(bankBefore?.balanceCents).toBe(981_000);

    // 预览统计笔数与实际级联清除笔数严格一致（含跨账户悬空退款 = 3 笔）
    expect(await countAccountTransactions(db, 'acc_wechat')).toBe(3);

    // 删除微信：其支出与转账被清除，退款原支出悬空一并清除；银行卡回滚 +200 -10
    const result = await deleteAccountWithTransactions(db, 'acc_wechat');
    expect(result.removedTransactionCount).toBe(3);
    expect(await getAccountById(db, 'acc_wechat')).toBeNull();
    const bankAfter = await getAccountById(db, 'acc_bank');
    expect(bankAfter?.balanceCents).toBe(1_000_000);
    expect(await listAccountTransactions(db, 'acc_bank')).toHaveLength(0);

    // 关闭可选后拒绝新账目，但历史编辑不受影响
    await db.run('UPDATE accounts SET is_selectable = 0 WHERE id = ?', ['acc_alipay']);
    await expect(
      createTransaction(db, {
        type: 'expense',
        amountCents: 100,
        categoryId: 'cat_exp_food',
        accountId: 'acc_alipay',
        toAccountId: null,
        occurredOn: '2026-11-23',
      })
    ).rejects.toThrow('不可选');

    // 保护最后一个可用账户
    await deleteAccountWithTransactions(db, 'acc_bank');
    await deleteAccountWithTransactions(db, 'acc_alipay');
    await deleteAccountWithTransactions(db, 'acc_cash');
    await deleteAccountWithTransactions(db, 'acc_credit');
    await expect(deleteAccountWithTransactions(db, 'acc_wallet')).rejects.toThrow(
      '至少需要保留一个可用账户'
    );
  });

  it('删除最后一个可选账户被拒绝（剩余账户均不可选）', async () => {
    await db.run('UPDATE accounts SET is_selectable = 0 WHERE id != ?', ['acc_wallet']);
    await expect(deleteAccountWithTransactions(db, 'acc_wallet')).rejects.toThrow(
      '至少需要保留一个可选账户'
    );
    // 归档后的可选账户不受该保护约束（本就已不可选）
    await db.run('UPDATE accounts SET is_archived = 1 WHERE id = ?', ['acc_bank']);
    await deleteAccountWithTransactions(db, 'acc_bank');
    expect(await getAccountById(db, 'acc_bank')).toBeNull();
  });

  it('删除报销核销流水时同步回退报销记录为待报销，避免永久假核销', async () => {
    const expense = await createTransaction(db, {
      type: 'expense',
      amountCents: 12_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-20',
      note: '出差餐费',
    });
    await markExpenseForReimbursement(db, { transactionId: expense.id });
    const settled = await settleReimbursement(db, {
      transactionId: expense.id,
      mode: 'refund',
      amountCents: 12_000,
      accountId: 'acc_bank',
      occurredOn: '2026-11-22',
    });
    expect(settled.status).toBe('reimbursed');
    expect(settled.settlementTransactionId).toBeTruthy();

    await deleteTransaction(db, settled.settlementTransactionId!);
    const overview = await getReimbursementOverview(db);
    expect(overview.pending).toHaveLength(1);
    expect(overview.reimbursed).toHaveLength(0);
    expect(overview.pending[0]?.record.transactionId).toBe(expense.id);
    expect(overview.pending[0]?.record.settlementTransactionId).toBeNull();
  });
});
