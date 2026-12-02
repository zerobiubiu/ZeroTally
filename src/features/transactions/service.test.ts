import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { seedDefaultData } from '../../db/seed';
import {
  __resetDiagnosticsForTests,
  getDiagnosticEntries,
} from '../../shared/diagnostics/logger';
import type { SqlExecutor } from '../../db/types';
import {
  adjustAccountBalance,
  createAccount,
  archiveAccount,
  getAccountById,
  getAssetOverview,
  listAccounts,
  updateAccountStatementDayRule,
} from '../accounts/service';
import { listCategories } from '../categories/service';
import { insertTransactionRow } from './repository';
import { resolveRememberedAccountId } from './rules';
import {
  countAccountTransactions,
  createRefundTransaction,
  createRepaymentTransaction,
  createTransaction,
  createTransactionsBatch,
  deleteAccountWithTransactions,
  deleteTransaction,
  getAccountBalanceFlows,
  getAllLedger,
  getCategoryAccountMemory,
  getCounterpartyBreakdown,
  getCreditCycleDetail,
  getCreditCycles,
  getMonthlyLedger,
  getPeriodLedgerPage,
  getTransactionById,
  getYearlyLedger,
  listAccountTransactions,
  listAccountTransactionsPage,
  listTransactionRefunds,
  searchTransactions,
  settleAccountBalance,
  updateRefundTransaction,
  updateRepaymentTransaction,
  updateTransaction,
} from './service';

describe('transactions 事务与余额联动集成测试（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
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

  it('关联抵扣式退款：支持多次部分退款、编辑退款、防超退、抵扣月支出并在删原支出时连带回滚', async () => {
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

    // 删除原支出：连带删除剩余退款1 并精确回滚全部受影响账户至初始值
    await deleteTransaction(db, expense.id);
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(50_000);
    expect(await getTransactionById(db, refund1.id)).toBeNull();
  });

  it('按年查询全年账单汇总与按日分组流水', async () => {
    await createTransaction(db, {
      type: 'expense',
      amountCents: 3_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-02-14',
    });
    await createTransaction(db, {
      type: 'income',
      amountCents: 50_000,
      categoryId: 'cat_inc_salary',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-05',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 9_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2025-12-30',
    });

    const yearly = await getYearlyLedger(db, 2026);
    expect(yearly.mode).toBe('year');
    expect(yearly.periodKey).toBe('2026');
    expect(yearly.summary.expenseCents).toBe(3_000);
    expect(yearly.summary.incomeCents).toBe(50_000);
    expect(yearly.sections).toHaveLength(2);

    const all = await getAllLedger(db);
    expect(all.mode).toBe('all');
    expect(all.periodKey).toBe('all');
    expect(all.summary.expenseCents).toBe(12_000);
    expect(all.summary.incomeCents).toBe(50_000);
    expect(all.summary.balanceCents).toBe(38_000);
    expect(all.sections).toHaveLength(3);
    expect(all.sections[0]?.occurredOn).toBe('2026-11-05');
    expect(all.sections[2]?.occurredOn).toBe('2025-12-30');
  });

  it('从历史流水派生分类账户记忆：支持两级回退、排除退款/转账、归档账户自动退回并随删改实时自洽', async () => {
    const categories = await listCategories(db);
    const activeAccounts = await listAccounts(db);

    // 1. 餐饮 · 午餐用微信；餐饮 · 晚餐随后用支付宝（按操作顺序，大类最新记忆应为支付宝）
    await createTransaction(db, {
      type: 'expense',
      amountCents: 2_800,
      categoryId: 'cat_exp_food_lunch',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-26',
    });
    const dinnerTx = await createTransaction(db, {
      type: 'expense',
      amountCents: 4_500,
      categoryId: 'cat_exp_food_dinner',
      accountId: 'acc_alipay',
      toAccountId: null,
      occurredOn: '2026-11-20', // 账单日期更早，但录入更晚，应按操作先后胜出
    });

    // 2. 工资收入入账银行卡
    await createTransaction(db, {
      type: 'income',
      amountCents: 800_000,
      categoryId: 'cat_inc_salary',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-10',
    });

    // 3. 服装买衣服先用微信，再用信用卡；并对微信那笔退回支付宝，且记一笔转账
    const clothesWechat = await createTransaction(db, {
      type: 'expense',
      amountCents: 15_000,
      categoryId: 'cat_exp_clothing_clothes',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-21',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 30_000,
      categoryId: 'cat_exp_clothing_clothes',
      accountId: 'acc_credit',
      toAccountId: null,
      occurredOn: '2026-11-22',
    });
    // 退款退到支付宝，绝不可污染「服装 · 衣服」的支出记忆
    await createRefundTransaction(db, {
      originalTransactionId: clothesWechat.id,
      amountCents: 5_000,
      accountId: 'acc_alipay',
      occurredOn: '2026-11-26',
    });
    // 转账绝不计入收支记忆
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 10_000,
      categoryId: null,
      accountId: 'acc_bank',
      toAccountId: 'acc_cash',
      occurredOn: '2026-11-26',
    });

    const memory1 = await getCategoryAccountMemory(db);
    // 精确分类记忆
    expect(memory1.byCategoryId.cat_exp_food_lunch).toBe('acc_wechat');
    expect(memory1.byCategoryId.cat_exp_food_dinner).toBe('acc_alipay');
    expect(memory1.byCategoryId.cat_exp_clothing_clothes).toBe('acc_credit');
    expect(memory1.byCategoryId.cat_inc_salary).toBe('acc_bank');
    // 所属一级大类记忆（餐饮最新操作是晚餐支付宝；支出最新操作是信用卡买衣服）
    expect(memory1.byRootCategoryId.cat_exp_food).toBe('acc_alipay');
    expect(memory1.byType.expense).toBe('acc_credit');
    expect(memory1.byType.income).toBe('acc_bank');

    // 新子分类「餐饮 · 早餐」无直接记录 -> 回退大类记忆「支付宝」
    expect(
      resolveRememberedAccountId({
        txType: 'expense',
        categoryId: 'cat_exp_food_breakfast',
        categories,
        accounts: activeAccounts,
        memory: memory1,
      })
    ).toBe('acc_alipay');

    // 4. 停用信用卡后，「服装 · 衣服」自动平滑回退到先前活跃账户「微信」（而非被退款支付宝污染）
    await archiveAccount(db, 'acc_credit');
    const memoryAfterArchive = await getCategoryAccountMemory(db);
    expect(memoryAfterArchive.byCategoryId.cat_exp_clothing_clothes).toBe('acc_wechat');

    // 5. 删除支付宝晚餐流水后，餐饮大类记忆实时回到「微信」
    await deleteTransaction(db, dinnerTx.id);
    const memoryAfterDelete = await getCategoryAccountMemory(db);
    expect(memoryAfterDelete.byCategoryId.cat_exp_food_dinner).toBeUndefined();
    expect(memoryAfterDelete.byRootCategoryId.cat_exp_food).toBe('acc_wechat');
  });

  it('平账默认仅调整余额不生成记录；勾选生成平账记录时写入分类收支并在总明细与账户详情同步可见', async () => {
    // 1. 默认平账（未勾选生成平账记录）：10000 -> 11070.45 元，仅调整账户余额，不写入任何明细
    const plain = await settleAccountBalance(db, 'acc_bank', 1_107_045);
    expect(plain.deltaCents).toBe(107_045);
    expect(plain.record).toBeNull();
    expect(plain.account.balanceCents).toBe(1_107_045);
    expect(await listAccountTransactions(db, 'acc_bank')).toHaveLength(0);
    const allAfterPlain = await getAllLedger(db);
    expect(allAfterPlain.summary.transactionCount).toBe(0);
    expect(allAfterPlain.summary.incomeCents).toBe(0);
    expect(allAfterPlain.summary.expenseCents).toBe(0);

    // 2. 勾选生成平账记录：向上平账 99631 元，落「其他收入」，备注含旧新余额，明细与账户详情单源可见
    const up = await settleAccountBalance(db, 'acc_bank', 11_070_145, { generateRecord: true });
    expect(up.deltaCents).toBe(9_963_100);
    expect(up.record?.type).toBe('income');
    expect(up.record?.categoryId).toBe('cat_inc_other');
    expect(up.record?.note).toBe('平账(11,070.45 ~ 110,701.45)');
    expect(up.account.balanceCents).toBe(11_070_145);
    expect((await listAccountTransactions(db, 'acc_bank')).map((item) => item.id)).toContain(
      up.record!.id
    );
    expect((await getAllLedger(db)).summary.incomeCents).toBe(9_963_100);

    // 3. 勾选生成平账记录：向下平账 1000 元，落「其他支出」；删除后余额精准回滚
    const down = await settleAccountBalance(db, 'acc_bank', 10_970_145, { generateRecord: true });
    expect(down.record?.type).toBe('expense');
    expect(down.record?.categoryId).toBe('cat_exp_other');
    await deleteTransaction(db, down.record!.id);
    expect((await getAccountById(db, 'acc_bank'))?.balanceCents).toBe(11_070_145);

    // 4. 指定已归档分类被拒绝
    await db.run('UPDATE categories SET is_archived = 1 WHERE id = ?', ['cat_inc_other']);
    await expect(
      settleAccountBalance(db, 'acc_bank', 12_000_000, {
        generateRecord: true,
        categoryId: 'cat_inc_other',
      })
    ).rejects.toThrow('平账分类不可用');

    // 5. 已归档账户禁止平账
    await archiveAccount(db, 'acc_bank');
    await expect(settleAccountBalance(db, 'acc_bank', 10_000_000)).rejects.toThrow(
      '已归档账户不可平账'
    );
  });

  it('平账与编辑账目各聚合为一条日志：before/after 状态、步骤链与耗时齐备，失败另发一条 error 终态', async () => {
    __resetDiagnosticsForTests();

    // 平账（生成记录）：10000 -> 10500 元，一条 info 终态
    const settled = await settleAccountBalance(db, 'acc_bank', 1_050_000, {
      generateRecord: true,
    });
    const settleEntries = getDiagnosticEntries().filter((e) => e.event === 'balance_settled');
    expect(settleEntries).toHaveLength(1);
    const settleData = settleEntries[0]!.data!;
    expect(settleEntries[0]!.level).toBe('info');
    expect(settleData.before).toEqual({ accountId: 'acc_bank', balanceCents: 1_000_000 });
    expect(settleData.after).toEqual({ accountId: 'acc_bank', balanceCents: 1_050_000 });
    expect(settleData.deltaCents).toBe(50_000);
    expect(settleData.generatedRecord).toMatchObject({
      id: settled.record!.id,
      type: 'income',
      amountCents: 50_000,
      categoryId: 'cat_inc_other',
    });
    expect((settleData.steps as { step: string; ok: boolean }[]).map((s) => s.step)).toEqual([
      '读取账户快照',
      '生成平账记录',
      '写入目标余额',
    ]);
    expect(typeof settleData.durationMs).toBe('number');

    // 编辑账目：金额 300 -> 450 元，before/after 快照与账户余额前后成对
    __resetDiagnosticsForTests();
    const expense = await createTransaction(db, {
      type: 'expense',
      amountCents: 30_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-20',
    });
    await updateTransaction(db, expense.id, {
      type: 'expense',
      amountCents: 45_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-20',
    });
    const updateEntries = getDiagnosticEntries().filter((e) => e.event === 'transaction_updated');
    expect(updateEntries).toHaveLength(1);
    const updateData = updateEntries[0]!.data!;
    expect(updateData.before).toMatchObject({ id: expense.id, amountCents: 30_000 });
    expect(updateData.after).toMatchObject({ id: expense.id, amountCents: 45_000 });
    expect(updateData.accountBalances).toEqual({
      before: ['acc_bank', 1_020_000],
      after: ['acc_bank', 1_005_000],
    });
    expect((updateData.steps as { step: string }[]).map((s) => s.step)).toEqual([
      '读取账目快照',
      '校验引用',
      '写入流水行',
      '回滚旧增量并应用新增量',
    ]);

    // 失败路径：归档账户平账被拒，仅一条 error 终态且带失败步骤
    __resetDiagnosticsForTests();
    await archiveAccount(db, 'acc_wechat');
    __resetDiagnosticsForTests();
    await expect(settleAccountBalance(db, 'acc_wechat', 100)).rejects.toThrow(
      '已归档账户不可平账'
    );
    const failed = getDiagnosticEntries();
    expect(failed).toHaveLength(1);
    expect(failed[0]!.level).toBe('error');
    expect(failed[0]!.event).toBe('balance_settled_failed');
    expect(failed[0]!.data?.failedStep).toBe('start');
    expect(failed[0]!.data?.steps).toEqual([
      { step: 'start', ok: false, error: '已归档账户不可平账，请先恢复归档' },
    ]);
    __resetDiagnosticsForTests();
  });

  it('还款手续费同事务生成独立支出流水：编辑冲抵重建、删除还款连带清除且余额自洽', async () => {
    // 信用卡先消费 500 元形成欠款
    await createTransaction(db, {
      type: 'expense',
      amountCents: 50_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_credit',
      toAccountId: null,
      occurredOn: '2026-11-10',
    });
    // 银行卡还款 300 元 + 手续费 12 元：负债 -50000 -> -20000，银行卡 1000000 -> 968800
    const repayment = await createRepaymentTransaction(db, {
      liabilityAccountId: 'acc_credit',
      sourceAccountId: 'acc_bank',
      amountCents: 30_000,
      occurredOn: '2026-11-15',
      feeCents: 1_200,
    });
    expect((await getAccountById(db, 'acc_credit'))?.balanceCents).toBe(-20_000);
    expect((await getAccountById(db, 'acc_bank'))?.balanceCents).toBe(968_800);
    const bankTxs = await listAccountTransactions(db, 'acc_bank');
    const feeRow = bankTxs.find((t) => t.note.startsWith('还款手续费'));
    expect(feeRow?.amountCents).toBe(1_200);
    expect(feeRow?.feeOfId).toBe(repayment.id);
    expect(feeRow?.note).toBe('还款手续费');
    expect(feeRow?.categoryId).toBe('cat_exp_other');

    // 编辑：手续费改为 5 元，旧手续费流水冲抵后重建，余额按净差额重算
    await updateRepaymentTransaction(db, repayment.id, {
      sourceAccountId: 'acc_bank',
      amountCents: 30_000,
      occurredOn: '2026-11-15',
      feeCents: 500,
    });
    expect((await getAccountById(db, 'acc_bank'))?.balanceCents).toBe(969_500);
    const feeRowsAfterEdit = (await listAccountTransactions(db, 'acc_bank')).filter((t) =>
      t.note.startsWith('还款手续费')
    );
    expect(feeRowsAfterEdit).toHaveLength(1);
    expect(feeRowsAfterEdit[0]?.amountCents).toBe(500);

    // 删除还款：本金与手续费一并回滚，银行卡回到 1000000，信用卡回到 -50000
    await deleteTransaction(db, repayment.id);
    expect((await getAccountById(db, 'acc_bank'))?.balanceCents).toBe(1_000_000);
    expect((await getAccountById(db, 'acc_credit'))?.balanceCents).toBe(-50_000);
    expect(
      (await listAccountTransactions(db, 'acc_bank')).filter((t) =>
        t.note.startsWith('还款手续费')
      )
    ).toHaveLength(0);

    // 无账户直接还款不支持手续费
    await expect(
      createRepaymentTransaction(db, {
        liabilityAccountId: 'acc_credit',
        sourceAccountId: null,
        amountCents: 1_000,
        occurredOn: '2026-11-16',
        feeCents: 100,
      })
    ).rejects.toThrow('无账户直接还款不支持手续费');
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

  it('负债还款完整闭环：支持资产转入与无账户直接还款、编辑切换、删除回滚与非法账户拦截', async () => {
    // 信用卡初始欠款 1200 元（-120000），银行卡初始 10000 元（1000000），净资产基准先读取
    const overviewBefore = await getAssetOverview(db);
    const creditInitial = (await getAccountById(db, 'acc_credit'))!.balanceCents;
    const bankInitial = (await getAccountById(db, 'acc_bank'))!.balanceCents;

    // 1. 资产转入还款 500 元：银行卡 -500、信用卡 +500（欠款减至 700），净资产不变
    const repAsset = await createRepaymentTransaction(db, {
      liabilityAccountId: 'acc_credit',
      sourceAccountId: 'acc_bank',
      amountCents: 50_000,
      occurredOn: '2026-11-26',
      note: '银行卡还账单',
    });
    expect(repAsset.type).toBe('repayment');
    expect((await getAccountById(db, 'acc_credit'))!.balanceCents).toBe(creditInitial + 50_000);
    expect((await getAccountById(db, 'acc_bank'))!.balanceCents).toBe(bankInitial - 50_000);
    expect((await getAssetOverview(db)).summary.netWorthCents).toBe(
      overviewBefore.summary.netWorthCents
    );

    // 双向账户流水均可查到该笔还款
    const creditTxs = await listAccountTransactions(db, 'acc_credit');
    const bankTxs = await listAccountTransactions(db, 'acc_bank');
    expect(creditTxs.some((t) => t.id === repAsset.id)).toBe(true);
    expect(bankTxs.some((t) => t.id === repAsset.id)).toBe(true);

    // 2. 无账户支出直接还款 300 元：信用卡再 +300，银行卡不变，净资产增加 300，且不计入月度收支
    const repDirect = await createRepaymentTransaction(db, {
      liabilityAccountId: 'acc_credit',
      sourceAccountId: null,
      amountCents: 30_000,
      occurredOn: '2026-11-27',
      note: '家人代还',
    });
    expect((await getAccountById(db, 'acc_credit'))!.balanceCents).toBe(creditInitial + 80_000);
    expect((await getAccountById(db, 'acc_bank'))!.balanceCents).toBe(bankInitial - 50_000);
    expect((await getAssetOverview(db)).summary.netWorthCents).toBe(
      overviewBefore.summary.netWorthCents + 30_000
    );

    const ledger = await getMonthlyLedger(db, '2026-11');
    expect(ledger.summary.expenseCents).toBe(0);
    expect(ledger.summary.incomeCents).toBe(0);
    expect(ledger.summary.transactionCount).toBe(2);

    // 3. 编辑还款：把无账户直接还款 300 改为支付宝转入 400
    const alipayInitial = (await getAccountById(db, 'acc_alipay'))!.balanceCents;
    await updateRepaymentTransaction(db, repDirect.id, {
      sourceAccountId: 'acc_alipay',
      amountCents: 40_000,
      occurredOn: '2026-11-27',
      note: '改由支付宝转入',
    });
    expect((await getAccountById(db, 'acc_credit'))!.balanceCents).toBe(creditInitial + 90_000);
    expect((await getAccountById(db, 'acc_alipay'))!.balanceCents).toBe(alipayInitial - 40_000);

    // 4. 删除两笔还款后所有账户余额精确回滚到初始值
    await deleteTransaction(db, repAsset.id);
    await deleteTransaction(db, repDirect.id);
    expect((await getAccountById(db, 'acc_credit'))!.balanceCents).toBe(creditInitial);
    expect((await getAccountById(db, 'acc_bank'))!.balanceCents).toBe(bankInitial);
    expect((await getAccountById(db, 'acc_alipay'))!.balanceCents).toBe(alipayInitial);

    // 5. 边界校验：资产账户不可被还款；付款来源不可为负债账户或已归档账户
    await expect(
      createRepaymentTransaction(db, {
        liabilityAccountId: 'acc_bank',
        sourceAccountId: null,
        amountCents: 1_000,
        occurredOn: '2026-11-27',
      })
    ).rejects.toThrow('仅负债类型账户支持还款');

    await expect(
      createRepaymentTransaction(db, {
        liabilityAccountId: 'acc_credit',
        sourceAccountId: 'acc_credit',
        amountCents: 1_000,
        occurredOn: '2026-11-27',
      })
    ).rejects.toThrow('不能相同');

    await archiveAccount(db, 'acc_cash');
    await expect(
      createRepaymentTransaction(db, {
        liabilityAccountId: 'acc_credit',
        sourceAccountId: 'acc_cash',
        amountCents: 1_000,
        occurredOn: '2026-11-27',
      })
    ).rejects.toThrow('已归档');
  });

  it('多维搜索与分页查询：支持关键词/类型/一级含二级分类/账户/日期/金额组合筛选', async () => {
    const t1 = await createTransaction(db, {
      type: 'expense',
      amountCents: 3_500,
      categoryId: 'cat_exp_food_lunch',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-11-10',
      note: '瑞幸咖啡_50%券',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 12_800,
      categoryId: 'cat_exp_food_dinner',
      accountId: 'acc_alipay',
      toAccountId: null,
      occurredOn: '2026-11-12',
      note: '朋友聚餐火锅',
    });
    await createTransaction(db, {
      type: 'income',
      amountCents: 500_000,
      categoryId: 'cat_inc_salary',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-15',
      note: '11月工资',
    });
    await createRefundTransaction(db, {
      originalTransactionId: t1.id,
      amountCents: 1_500,
      accountId: 'acc_wechat',
      occurredOn: '2026-11-16',
      note: '咖啡退差价',
    });

    // 1. 关键词转义 % 和 _ 精确命中备注
    const byKeyword = await searchTransactions(db, { keyword: '咖啡_50%' });
    expect(byKeyword.totalCount).toBe(1);
    expect(byKeyword.items[0]?.id).toBe(t1.id);

    // 2. 选一级分类「餐饮」自动命中其下所有二级分类（午餐、晚餐与退款）
    const byRootCat = await searchTransactions(db, { categoryId: 'cat_exp_food' });
    expect(byRootCat.totalCount).toBe(3);
    expect(byRootCat.totalExpenseCents).toBe(16_300);
    expect(byRootCat.totalRefundCents).toBe(1_500);

    // 3. 组合筛选（类型 + 金额区间 + 分页）
    const page1 = await searchTransactions(db, {
      types: ['expense'],
      minAmountCents: 3_000,
      maxAmountCents: 20_000,
      limit: 1,
      offset: 0,
    });
    expect(page1.totalCount).toBe(2);
    expect(page1.items).toHaveLength(1);
    expect(page1.hasMore).toBe(true);

    const page2 = await searchTransactions(db, {
      types: ['expense'],
      minAmountCents: 3_000,
      maxAmountCents: 20_000,
      limit: 1,
      offset: 1,
    });
    expect(page2.items).toHaveLength(1);
    expect(page2.hasMore).toBe(false);
    expect(page2.items[0]?.id).not.toBe(page1.items[0]?.id);
  });

  it('明细周期分页与单账户分页：SQL 汇总口径与全量一致且无 1000 笔截断', async () => {
    const exp1 = await createTransaction(db, {
      type: 'expense',
      amountCents: 10_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-01',
    });
    await createRefundTransaction(db, {
      originalTransactionId: exp1.id,
      amountCents: 2_500,
      accountId: 'acc_bank',
      occurredOn: '2026-11-02',
    });
    await createTransaction(db, {
      type: 'income',
      amountCents: 50_000,
      categoryId: 'cat_inc_salary',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-03',
    });
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 8_000,
      categoryId: null,
      accountId: 'acc_bank',
      toAccountId: 'acc_wechat',
      occurredOn: '2026-11-04',
    });

    const full = await getMonthlyLedger(db, '2026-11');
    const p1 = await getPeriodLedgerPage(db, {
      mode: 'month',
      monthKey: '2026-11',
      year: 2026,
      limit: 2,
      offset: 0,
    });
    expect(p1.summary).toEqual(full.summary);
    expect(p1.items).toHaveLength(2);
    expect(p1.hasMore).toBe(true);

    const p2 = await getPeriodLedgerPage(db, {
      mode: 'month',
      monthKey: '2026-11',
      year: 2026,
      limit: 2,
      offset: 2,
    });
    expect(p2.items).toHaveLength(2);
    expect(p2.hasMore).toBe(false);

    const accP1 = await listAccountTransactionsPage(db, 'acc_bank', { limit: 3, offset: 0 });
    expect(accP1.items).toHaveLength(3);
    expect(accP1.hasMore).toBe(true);
    const accP2 = await listAccountTransactionsPage(db, 'acc_bank', { limit: 3, offset: 3 });
    expect(accP2.items).toHaveLength(1);
    expect(accP2.hasMore).toBe(false);
  });

  it('快捷批量记账在单一事务内原子写入多笔并合并余额，异常时全部回滚', async () => {
    const beforeBank = (await getAccountById(db, 'acc_bank'))!.balanceCents;
    const created = await createTransactionsBatch(db, [
      {
        type: 'expense',
        amountCents: 2_500,
        categoryId: 'cat_exp_food',
        accountId: 'acc_bank',
        toAccountId: null,
        occurredOn: '2026-11-27',
        note: '早餐',
      },
      {
        type: 'expense',
        amountCents: 1_500,
        categoryId: 'cat_exp_transport',
        accountId: 'acc_bank',
        toAccountId: null,
        occurredOn: '2026-11-27',
        note: '地铁',
      },
      {
        type: 'income',
        amountCents: 10_000,
        categoryId: 'cat_inc_other',
        accountId: 'acc_bank',
        toAccountId: null,
        occurredOn: '2026-11-27',
        note: '报销到账',
      },
    ]);
    expect(created).toHaveLength(3);
    expect((await getAccountById(db, 'acc_bank'))!.balanceCents).toBe(
      beforeBank - 2_500 - 1_500 + 10_000
    );

    // 若其中某笔引用不存在账户，整个批次全部回滚，余额不受污染
    const snap = (await getAccountById(db, 'acc_bank'))!.balanceCents;
    await expect(
      createTransactionsBatch(db, [
        {
          type: 'expense',
          amountCents: 5_000,
          categoryId: 'cat_exp_food',
          accountId: 'acc_bank',
          toAccountId: null,
          occurredOn: '2026-11-27',
        },
        {
          type: 'expense',
          amountCents: 1_000,
          categoryId: 'cat_exp_food',
          accountId: 'acc_missing_id',
          toAccountId: null,
          occurredOn: '2026-11-27',
        },
      ])
    ).rejects.toThrow('所选账户不存在');
    expect((await getAccountById(db, 'acc_bank'))!.balanceCents).toBe(snap);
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

  it('建户期初与默认利息入账不生成明细；历史遗留期初调账在列表与搜索中隐藏，遗留平账调账保留只读删除回滚', async () => {
    // 1. 非零资产建户与欠款建户均直接写入初始余额，不生成期初流水
    const savings = await createAccount(db, {
      name: '工行储蓄',
      templateType: 'funds',
      category: 'bank',
      initialBalanceCents: 50_000,
      icon: 'card-outline',
      color: '#0284C7',
    });
    expect(savings.balanceCents).toBe(50_000);
    expect(await listAccountTransactions(db, savings.id)).toHaveLength(0);

    const debt = await createAccount(db, {
      name: '向王五借钱',
      templateType: 'debt',
      category: 'loan',
      initialBalanceCents: -100_000,
      counterparty: '王五',
      interestRateBp: 500,
      interestStartDate: '2026-01-01',
      icon: 'receipt-outline',
      color: '#C25A00',
    });
    expect(await getAccountBalanceFlows(db, debt.id)).toEqual([]);
    expect(await getCounterpartyBreakdown(db, debt)).toEqual([
      { counterparty: '王五', balanceCents: -100_000 },
    ]);

    // 2. 利息入账（默认未勾选生成记录）仅更新余额并顺延起息日，不写入明细
    const interestRes = await settleAccountBalance(db, debt.id, -102_500, {
      interestPosting: true,
    });
    expect(interestRes.record).toBeNull();
    expect(interestRes.account.balanceCents).toBe(-102_500);
    expect(interestRes.account.interestStartDate).not.toBe('2026-01-01');
    expect(await listAccountTransactions(db, debt.id)).toHaveLength(0);

    // 3. 兼容旧库已存在的历史 adjustment 记录：opening 在全部列表/分页/搜索中隐藏，settle 可见但禁改且支持删账回滚
    const now = new Date().toISOString();
    await insertTransactionRow(db, {
      id: 'tx_legacy_opening',
      type: 'adjustment',
      amountCents: 50_000,
      categoryId: null,
      accountId: savings.id,
      toAccountId: null,
      refundOfId: null,
      feeOfId: null,
      cycleStatementDate: null,
      counterparty: '',
      adjustmentKind: 'opening',
      adjustmentDeltaCents: 50_000,
      balanceBeforeCents: 0,
      balanceAfterCents: 50_000,
      occurredOn: '2026-12-01',
      note: '',
      createdAt: now,
      updatedAt: now,
    });
    await insertTransactionRow(db, {
      id: 'tx_legacy_settle',
      type: 'adjustment',
      amountCents: 5_000,
      categoryId: null,
      accountId: savings.id,
      toAccountId: null,
      refundOfId: null,
      feeOfId: null,
      cycleStatementDate: null,
      counterparty: '',
      adjustmentKind: 'settle',
      adjustmentDeltaCents: 5_000,
      balanceBeforeCents: 50_000,
      balanceAfterCents: 55_000,
      occurredOn: '2026-12-01',
      note: '',
      createdAt: now,
      updatedAt: now,
    });

    const all = await getAllLedger(db);
    expect(all.summary.transactionCount).toBe(1);
    expect(all.sections.flatMap((s) => s.items).map((i) => i.id)).toEqual(['tx_legacy_settle']);
    expect(
      (await getPeriodLedgerPage(db, { mode: 'all', monthKey: '2026-12', year: 2026 })).items.map(
        (i) => i.id
      )
    ).toEqual(['tx_legacy_settle']);
    expect((await listAccountTransactions(db, savings.id)).map((i) => i.id)).toEqual([
      'tx_legacy_settle',
    ]);
    expect((await listAccountTransactionsPage(db, savings.id)).items.map((i) => i.id)).toEqual([
      'tx_legacy_settle',
    ]);
    expect((await searchTransactions(db, { keyword: '期初' })).totalCount).toBe(0);
    expect((await searchTransactions(db, { keyword: '平账' })).items.map((i) => i.id)).toEqual([
      'tx_legacy_settle',
    ]);

    // 遗留调账不可编辑，删除时仍精确回滚余额
    await expect(
      updateTransaction(db, 'tx_legacy_settle', {
        type: 'income',
        amountCents: 100,
        categoryId: 'cat_inc_other',
        accountId: savings.id,
        toAccountId: null,
        occurredOn: '2026-12-01',
      })
    ).rejects.toThrow('调账记录不支持直接编辑');
    await deleteTransaction(db, 'tx_legacy_settle');
    expect((await getAccountById(db, savings.id))?.balanceCents).toBe(45_000);
  });

  it('信用账期查询与详情支持出账日当天消费归属切换（next / current）并聚合消费/退款/还款明细', async () => {
    const credit = await createAccount(db, {
      name: '账期测试卡',
      templateType: 'credit',
      category: 'credit',
      initialBalanceCents: 0,
      statementDay: 20,
      repaymentDay: 10,
      icon: 'card-outline',
      color: '#D97706',
    });
    expect(credit.statementDayRule).toBe('next');

    const exp1 = await createTransaction(db, {
      type: 'expense',
      amountCents: 20_000,
      categoryId: 'cat_exp_food',
      accountId: credit.id,
      toAccountId: null,
      occurredOn: '2026-11-15',
      note: '期中消费',
    });
    await createRefundTransaction(db, {
      originalTransactionId: exp1.id,
      amountCents: 5_000,
      accountId: credit.id,
      occurredOn: '2026-11-18',
      note: '部分退款',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 10_000,
      categoryId: 'cat_exp_shopping',
      accountId: credit.id,
      toAccountId: null,
      occurredOn: '2026-11-20',
      note: '出账日当天消费',
    });
    await createRepaymentTransaction(db, {
      liabilityAccountId: credit.id,
      sourceAccountId: 'acc_bank',
      amountCents: 8_000,
      occurredOn: '2026-11-25',
      cycleStatementDate: '2026-11-20',
      note: '还 11 月账期',
    });

    const latestCreditNext = (await getAccountById(db, credit.id))!;
    const cyclesNext = await getCreditCycles(db, latestCreditNext, '2026-11-26');
    const novNext = cyclesNext.find((c) => c.statementDate === '2026-11-20')!;
    const decNext = cyclesNext.find((c) => c.statementDate === '2026-12-20')!;
    expect(novNext).toMatchObject({
      startDate: '2026-10-20',
      endDate: '2026-11-19',
      issued: true,
      dueDate: '2026-12-10',
      expenseCents: 20_000,
      refundCents: 5_000,
      netCents: 15_000,
      repaidCents: 8_000,
      remainingCents: 7_000,
    });
    expect(decNext).toMatchObject({
      startDate: '2026-11-20',
      endDate: '2026-12-19',
      issued: false,
      dueDate: '2027-01-10',
      expenseCents: 10_000,
      refundCents: 0,
      netCents: 10_000,
      repaidCents: 0,
      remainingCents: 10_000,
    });

    const detailNext = await getCreditCycleDetail(db, latestCreditNext, '2026-11-20', '2026-11-26');
    expect(detailNext?.spendingItems).toHaveLength(2);
    expect(detailNext?.repaymentItems).toHaveLength(1);
    expect(detailNext?.repaymentItems[0]?.amountCents).toBe(8_000);

    // 切换出账日当天消费归属为「计入本期」后，2026-11-20 的消费立即并入 2026-11-20 账期
    await updateAccountStatementDayRule(db, credit.id, 'current');
    const latestCreditCurrent = (await getAccountById(db, credit.id))!;
    expect(latestCreditCurrent.statementDayRule).toBe('current');

    const cyclesCurrent = await getCreditCycles(db, latestCreditCurrent, '2026-11-26');
    const novCurrent = cyclesCurrent.find((c) => c.statementDate === '2026-11-20')!;
    const decCurrent = cyclesCurrent.find((c) => c.statementDate === '2026-12-20')!;
    expect(novCurrent).toMatchObject({
      startDate: '2026-10-21',
      endDate: '2026-11-20',
      issued: true,
      dueDate: '2026-12-10',
      expenseCents: 30_000,
      refundCents: 5_000,
      netCents: 25_000,
      repaidCents: 8_000,
      remainingCents: 17_000,
    });
    expect(decCurrent).toMatchObject({
      startDate: '2026-11-21',
      endDate: '2026-12-20',
      issued: false,
      expenseCents: 0,
      netCents: 0,
      remainingCents: 0,
    });

    const detailCurrent = await getCreditCycleDetail(
      db,
      latestCreditCurrent,
      '2026-11-20',
      '2026-11-26'
    );
    expect(detailCurrent?.spendingItems).toHaveLength(3);
    expect(detailCurrent?.repaymentItems).toHaveLength(1);
  });
});
