import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlExecutor } from '../../../db/types';
import { createAccount, getAccountById, getAssetOverview } from '../../accounts/service';
import {
  createRepaymentTransaction,
  createTransaction,
  createTransactionsBatch,
  deleteTransaction,
  getMonthlyLedger,
  listAccountTransactions,
  settleAccountBalance,
  updateRepaymentTransaction,
  updateTransaction,
} from '../service';
import { createTransactionsTestContext } from './test-helpers';

describe('transactions 写操作（新增 / 编辑 / 校验 / 模板限制）集成测试（真实 SQLite）', () => {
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

  it('支出、收入、信用卡消费与储蓄卡还款转账全流程余额与净资产严格自洽', async () => {
    // 1. 工资入账银行卡 +8000 元
    await createTransaction(db, {
      type: 'income',
      amountCents: 800_000,
      categoryId: 'cat_inc_salary',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-10',
      note: '11 月工资',
    });

    // 2. 微信餐饮支出 -68.50 元
    await createTransaction(db, {
      type: 'expense',
      amountCents: 6_850,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-12',
      note: '午餐',
    });

    // 3. 信用卡消费 -1200 元（欠款变为 -120000 分）
    await createTransaction(db, {
      type: 'expense',
      amountCents: 120_000,
      categoryId: 'cat_exp_shopping',
      accountId: 'acc_credit',
      toAccountId: null,
      occurredOn: '2026-11-15',
      note: '买冬季外套',
    });

    // 4. 银行卡向信用卡转账还款 500 元
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 50_000,
      categoryId: null,
      accountId: 'acc_bank',
      toAccountId: 'acc_credit',
      occurredOn: '2026-11-20',
      note: '信用卡部分还款',
    });

    const bank = await getAccountById(db, 'acc_bank');
    const wechat = await getAccountById(db, 'acc_wechat');
    const credit = await getAccountById(db, 'acc_credit');

    expect(bank?.balanceCents).toBe(1_750_000); // 10000 + 8000 - 500 = 17500 元
    expect(wechat?.balanceCents).toBe(43_150); // 500 - 68.50 = 431.50 元
    expect(credit?.balanceCents).toBe(-70_000); // -1200 + 500 = -700 元欠款

    const overview = await getAssetOverview(db);
    expect(overview.summary.totalAssetsCents).toBe(1_793_150);
    expect(overview.summary.totalLiabilitiesCents).toBe(70_000);
    expect(overview.summary.netWorthCents).toBe(1_723_150);

    // 验证月度统计：转账 500 元不计入月度支出或收入
    const ledger = await getMonthlyLedger(db, '2026-11');
    expect(ledger.summary.incomeCents).toBe(800_000);
    expect(ledger.summary.expenseCents).toBe(126_850);
    expect(ledger.summary.balanceCents).toBe(673_150);
    expect(ledger.summary.transferCents).toBe(50_000);
    expect(ledger.summary.transactionCount).toBe(4);

    // 验证信用卡账户详情流水同时包含消费与转入还款
    const creditTxs = await listAccountTransactions(db, 'acc_credit');
    expect(creditTxs).toHaveLength(2);
  });

  it('编辑账目（改金额、换账户、切类型）与删除账目均精确回滚并重算全部受影响账户', async () => {
    const tx = await createTransaction(db, {
      type: 'expense',
      amountCents: 10_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-25',
    });
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(40_000);

    // 将微信支出 100 元改为银行卡向支付宝转账 200 元
    await updateTransaction(db, tx.id, {
      type: 'transfer',
      amountCents: 20_000,
      categoryId: null,
      accountId: 'acc_bank',
      toAccountId: 'acc_alipay',
      occurredOn: '2026-11-25',
      note: '更正为转账',
    });

    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(50_000); // 微信全额回滚
    expect((await getAccountById(db, 'acc_bank'))?.balanceCents).toBe(980_000); // 银行卡 -200
    expect((await getAccountById(db, 'acc_alipay'))?.balanceCents).toBe(20_000); // 支付宝 +200

    // 删除该笔转账后，所有账户回到初始余额
    await deleteTransaction(db, tx.id);
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(50_000);
    expect((await getAccountById(db, 'acc_bank'))?.balanceCents).toBe(1_000_000);
    expect((await getAccountById(db, 'acc_alipay'))?.balanceCents).toBe(0);
  });

  it('分类类型不匹配时拒绝写入且保持账户余额不被污染', async () => {
    await expect(
      createTransaction(db, {
        type: 'expense',
        amountCents: 5_000,
        categoryId: 'cat_inc_salary', // 用收入分类记支出
        accountId: 'acc_wechat',
        toAccountId: null,
        occurredOn: '2026-11-25',
      })
    ).rejects.toThrow('不匹配');

    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(50_000);
  });

  it('模板交易限制在服务边界强制：debt/lent 仅转账，投资理财禁支出（含批量与还款两端）', async () => {
    const debt = await createAccount(db, {
      name: '张三借款',
      category: 'loan',
      initialBalanceCents: -100_000,
      icon: 'receipt-outline',
      color: '#C25A00',
    });
    const lent = await createAccount(db, {
      name: '借给李四',
      category: 'lent',
      initialBalanceCents: 50_000,
      icon: 'hand-left-outline',
      color: '#0284C7',
    });
    const fund = await createAccount(db, {
      name: '基金账户',
      category: 'investment',
      initialBalanceCents: 200_000,
      icon: 'trending-up-outline',
      color: '#D97706',
    });

    // debt：支出 / 收入 / 退款入账 / 还款目标与来源均被拒绝
    await expect(
      createTransaction(db, {
        type: 'expense',
        amountCents: 1_000,
        categoryId: 'cat_exp_food',
        accountId: debt.id,
        toAccountId: null,
        occurredOn: '2026-11-27',
      })
    ).rejects.toThrow('仅支持转账');
    await expect(
      createTransaction(db, {
        type: 'income',
        amountCents: 1_000,
        categoryId: 'cat_inc_other',
        accountId: debt.id,
        toAccountId: null,
        occurredOn: '2026-11-27',
      })
    ).rejects.toThrow('仅支持转账');
    await expect(
      createRepaymentTransaction(db, {
        liabilityAccountId: debt.id,
        sourceAccountId: 'acc_bank',
        amountCents: 1_000,
        occurredOn: '2026-11-27',
      })
    ).rejects.toThrow('仅支持转账');
    await expect(
      createRepaymentTransaction(db, {
        liabilityAccountId: 'acc_credit',
        sourceAccountId: lent.id,
        amountCents: 1_000,
        occurredOn: '2026-11-27',
      })
    ).rejects.toThrow('仅支持转账');

    // 批量记账同样被拦截且整批回滚
    const bankSnap = (await getAccountById(db, 'acc_bank'))!.balanceCents;
    await expect(
      createTransactionsBatch(db, [
        {
          type: 'expense',
          amountCents: 1_000,
          categoryId: 'cat_exp_food',
          accountId: 'acc_bank',
          toAccountId: null,
          occurredOn: '2026-11-27',
        },
        {
          type: 'expense',
          amountCents: 1_000,
          categoryId: 'cat_exp_food',
          accountId: debt.id,
          toAccountId: null,
          occurredOn: '2026-11-27',
        },
      ])
    ).rejects.toThrow('仅支持转账');
    expect((await getAccountById(db, 'acc_bank'))!.balanceCents).toBe(bankSnap);

    // 投资理财禁支出；转账两端放行（debt ↔ lent ↔ 资金账户）
    await expect(
      createTransaction(db, {
        type: 'expense',
        amountCents: 1_000,
        categoryId: 'cat_exp_food',
        accountId: fund.id,
        toAccountId: null,
        occurredOn: '2026-11-27',
      })
    ).rejects.toThrow('不支持直接支出');
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 10_000,
      categoryId: null,
      accountId: 'acc_bank',
      toAccountId: debt.id,
      occurredOn: '2026-11-27',
    });
    expect((await getAccountById(db, debt.id))!.balanceCents).toBe(-90_000);
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 5_000,
      categoryId: null,
      accountId: lent.id,
      toAccountId: 'acc_bank',
      occurredOn: '2026-11-27',
    });
    expect((await getAccountById(db, lent.id))!.balanceCents).toBe(45_000);

    // 平账不受交易限制（利息入账通道）：debt 欠款增加为更负
    await settleAccountBalance(db, debt.id, -91_000);
    expect((await getAccountById(db, debt.id))!.balanceCents).toBe(-91_000);

    // 回归 P0-10：debt/lent 平账禁止勾选生成收支记录；投资理财负差额禁生成支出记录，正差额允许生成收入记录
    await expect(
      settleAccountBalance(db, debt.id, -92_000, { generateRecord: true })
    ).rejects.toThrow('仅支持转账');
    await expect(
      settleAccountBalance(db, lent.id, 46_000, { generateRecord: true })
    ).rejects.toThrow('仅支持转账');
    await expect(
      settleAccountBalance(db, fund.id, 190_000, { generateRecord: true })
    ).rejects.toThrow('不支持直接支出');
    const fundGain = await settleAccountBalance(db, fund.id, 210_000, { generateRecord: true });
    expect(fundGain.record?.type).toBe('income');
    expect(fundGain.record?.amountCents).toBe(10_000);

    // 回归 P0-9：编辑还款保留投资理财作为原付款账户并新增手续费时拦截（手续费生成支出流水）
    const investRepay = await createRepaymentTransaction(db, {
      liabilityAccountId: 'acc_credit',
      sourceAccountId: fund.id,
      amountCents: 10_000,
      occurredOn: '2026-11-28',
    });
    await expect(
      updateRepaymentTransaction(db, investRepay.id, {
        sourceAccountId: fund.id,
        amountCents: 10_000,
        occurredOn: '2026-11-28',
        feeCents: 200,
      })
    ).rejects.toThrow('不支持直接支出');

    // 回归 P0-8：未归档但关闭 isSelectable 的 debt（有欠款）仍允许转账还款，lent（有待收）仍允许转账收款
    await db.run('UPDATE accounts SET is_selectable = 0 WHERE id IN (?, ?)', [debt.id, lent.id]);
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 5_000,
      categoryId: null,
      accountId: 'acc_bank',
      toAccountId: debt.id,
      occurredOn: '2026-11-28',
    });
    expect((await getAccountById(db, debt.id))!.balanceCents).toBe(-86_000);
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 5_000,
      categoryId: null,
      accountId: lent.id,
      toAccountId: 'acc_bank',
      occurredOn: '2026-11-28',
    });
    expect((await getAccountById(db, lent.id))!.balanceCents).toBe(40_000);
  });
});
