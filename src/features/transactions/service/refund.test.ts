import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlExecutor } from '../../../db/types';
import { getAccountById } from '../../accounts/service';
import { setRefundAccountingMode } from '../../settings/repository';
import {
  createRefundTransaction,
  createTransaction,
  deleteTransaction,
  getMonthlyLedger,
  getTransactionById,
  listTransactionRefunds,
  updateRefundTransaction,
  updateTransaction,
} from '../service';
import { createTransactionsTestContext } from './test-helpers';

describe('transactions 退款集成测试（真实 SQLite）', () => {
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

  it('冲减原支出：支持多次部分退款、编辑退款、超退并在删原支出时连带回滚', async () => {
    await setRefundAccountingMode(db, 'offset');
    // 微信支出 200 元购买外套
    const expense = await createTransaction(db, {
      type: 'expense',
      amountCents: 20_000,
      categoryId: 'cat_exp_clothing_clothes',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-20',
      note: '网购外套',
    });
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(30_000);

    // 第一次部分退款 60 元退回微信
    const refund1 = await createRefundTransaction(db, {
      originalTransactionId: expense.id,
      amountCents: 6_000,
      accountId: 'acc_wechat',
      occurredOn: '2026-11-21',
      note: '退差价',
    });
    // 第二次部分退款 80 元退回支付宝
    const refund2 = await createRefundTransaction(db, {
      originalTransactionId: expense.id,
      amountCents: 8_000,
      accountId: 'acc_alipay',
      occurredOn: '2026-11-22',
      note: '退部分商品',
    });

    // 原支出详情正确统计已退 140 元
    const expenseDetail = await getTransactionById(db, expense.id);
    expect(expenseDetail?.refundedCents).toBe(14_000);
    expect(await listTransactionRefunds(db, expense.id)).toHaveLength(2);

    // 月度统计：净支出 = 200 - 140 = 60 元，收入仍为 0（不虚增收入）
    const ledger = await getMonthlyLedger(db, '2026-11');
    expect(ledger.summary.expenseCents).toBe(6_000);
    expect(ledger.summary.incomeCents).toBe(0);
    expect(ledger.summary.refundCents).toBe(14_000);
    expect(ledger.summary.balanceCents).toBe(-6_000);

    // 账户余额精确联动
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(36_000); // 500 - 200 + 60
    expect((await getAccountById(db, 'acc_alipay'))?.balanceCents).toBe(8_000); // 0 + 80

    // 允许超额退款（如含运费/补偿金多退 70 元，总退款 210 > 原支出 200）
    const overRefund = await createRefundTransaction(db, {
      originalTransactionId: expense.id,
      amountCents: 7_000,
      accountId: 'acc_wechat',
      occurredOn: '2026-11-22',
      note: '运费补偿',
    });
    expect((await getTransactionById(db, expense.id))?.refundedCents).toBe(21_000);
    expect((await getMonthlyLedger(db, '2026-11')).summary).toMatchObject({
      expenseCents: -1_000,
      incomeCents: 0,
      balanceCents: 1_000,
    });
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(43_000);
    // 清理该超额退款验证余额精准回滚
    await deleteTransaction(db, overRefund.id);
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(36_000);

    // 原支出已有退款时，仍禁止更改类型（防止孤立退款）
    await expect(
      updateTransaction(db, expense.id, {
        type: 'income',
        amountCents: 20_000,
        categoryId: 'cat_inc_salary',
        accountId: 'acc_wechat',
        toAccountId: null,
        occurredOn: '2026-11-20',
      })
    ).rejects.toThrow('请先删除退款后再更改类型');

    // 编辑退款1：60 元 -> 50 元，账户余额同步回扣 10 元
    await updateRefundTransaction(db, refund1.id, {
      amountCents: 5_000,
      accountId: 'acc_wechat',
      occurredOn: '2026-11-21',
      note: '修正差价',
    });
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(35_000);

    // 单独删除退款2：支付宝扣回 80 元
    await deleteTransaction(db, refund2.id);
    expect((await getAccountById(db, 'acc_alipay'))?.balanceCents).toBe(0);
    expect((await getTransactionById(db, expense.id))?.refundedCents).toBe(5_000);
    expect((await getMonthlyLedger(db, '2026-11')).summary.expenseCents).toBe(15_000);

    // 删除原支出：连带删除剩余退款1 并精确回滚全部受影响账户至初始值
    await deleteTransaction(db, expense.id);
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(50_000);
    expect(await getTransactionById(db, refund1.id)).toBeNull();
  });
});
