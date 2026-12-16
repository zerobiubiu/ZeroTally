import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlExecutor } from '../../../db/types';
import {
  createAccount,
  archiveAccount,
  getAccountById,
  listAccounts,
  updateAccountStatementDayRule,
} from '../../accounts/service';
import { listCategories } from '../../categories/service';
import { setRefundAccountingMode } from '../../settings/repository';
import { insertTransactionRow } from '../repository';
import { resolveRememberedAccountId } from '../rules';
import {
  createRefundTransaction,
  createRepaymentTransaction,
  createTransaction,
  deleteTransaction,
  getAccountBalanceFlows,
  getAllLedger,
  getCategoryAccountMemory,
  getCounterpartyBreakdown,
  getCreditCycleDetail,
  getCreditCycles,
  getMonthlyLedger,
  getPeriodLedgerPage,
  getYearlyLedger,
  listAccountTransactions,
  listAccountTransactionsPage,
  searchTransactions,
  settleAccountBalance,
  updateTransaction,
} from '../service';
import { createTransactionsTestContext } from './test-helpers';

describe('transactions 查询与统计集成测试（真实 SQLite）', () => {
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
        categoryId: 'cat_exp_food_drinks',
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

    await setRefundAccountingMode(db, 'offset');
    expect(await getCreditCycles(db, latestCreditNext, '2026-11-26')).toEqual(cyclesNext);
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
