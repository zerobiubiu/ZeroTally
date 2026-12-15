/**
 * 跨模块回归：账期与还款、计息、对方子账、级联、日志可复现、周期入账原子性、清空与备份完整性。
 * 均在真实 SQLite 上经公开服务接口验证。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../db/node-test-client';
import { initializeSchema } from '../db/schema';
import { resetDatabase, seedDefaultData } from '../db/seed';
import type { SqlExecutor } from '../db/types';
import {
  __resetDiagnosticsForTests,
  getDiagnosticEntries,
} from '../shared/diagnostics/logger';
import { shiftIsoDate, getTodayIsoDate } from '../shared/date/date';
import { computeDailySimpleInterestCents } from './accounts/rules/interest-rules';
import { createAccount, getAccountById, listAccounts, updateAccount } from './accounts/service';
import type { Account, CreateAccountInput } from './accounts/types';
import { archiveCategory, createCategory, updateCategory } from './categories/service';
import {
  generateLedgerExport,
  importFullLedgerBackup,
  parseAndValidateFullBackup,
} from './export/service';
import {
  postFixedExpensePlan,
  processAutoDueRecurringPlans,
  upsertRecurringPlan,
} from './recurring/service';
import {
  markExpenseForReimbursement,
  settleReimbursement,
} from './reimbursement/service';
import { getAppSetting, setAppSetting } from './settings/repository';
import {
  createRefundTransaction,
  createRepaymentTransaction,
  createTransaction,
  createTransactionsBatch,
  deleteAccountWithTransactions,
  deleteTransaction,
  getAccountBalanceFlows,
  getCounterpartyBreakdown,
  getCreditCycles,
  settleAccountBalance,
  updateRepaymentTransaction,
  updateTransaction,
} from './transactions/service';

const TODAY = '2026-11-30';

describe('账本完整性回归（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  const account = (input: Partial<CreateAccountInput> = {}): Promise<Account> =>
    createAccount(db, {
      name: '银行卡',
      category: 'bank',
      initialBalanceCents: 1_000_000,
      icon: 'wallet-outline',
      color: '#017853',
      ...input,
    });
  const expense = (accountId: string, amountCents: number, occurredOn: string) =>
    createTransaction(db, {
      type: 'expense',
      amountCents,
      categoryId: 'cat_exp_other',
      accountId,
      toAccountId: null,
      occurredOn,
    });
  const lastLog = () => getDiagnosticEntries().at(-1)!;
  const fixedPlan = (accountId: string) =>
    upsertRecurringPlan(db, {
      name: '房租',
      kind: 'fixed_expense',
      amountCents: 300,
      enabled: true,
      autoPost: true,
      frequency: 'monthly',
      dayOfCycle: 1,
      accountId,
      categoryId: 'cat_exp_other',
      note: '',
    } as Parameters<typeof upsertRecurringPlan>[1]);
  const countTransactions = async () =>
    (await db.getAll('SELECT id FROM transactions')).length;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
    __resetDiagnosticsForTests();
  });

  afterEach(() => {
    close();
    __resetDiagnosticsForTests();
  });

  it('出账日当天消费计入下一期；指定账期还款只抵该期，全额还款从最早期抵扣', async () => {
    const card = await account({ category: 'credit', statementDay: 20, initialBalanceCents: 0 });
    const bank = await account();
    await expense(card.id, 10_000, '2026-10-10');
    await expense(card.id, 20_000, '2026-11-19');
    await expense(card.id, 40_000, '2026-11-20');
    const remaining = async () => {
      const fresh = (await getAccountById(db, card.id))!;
      return (await getCreditCycles(db, fresh, TODAY)).map((c) => [c.statementDate, c.remainingCents]);
    };
    expect(await remaining()).toEqual([
      ['2026-10-20', 10_000],
      ['2026-11-20', 20_000],
      ['2026-12-20', 40_000],
    ]);

    const tagged = await createRepaymentTransaction(db, {
      liabilityAccountId: card.id,
      sourceAccountId: bank.id,
      amountCents: 20_000,
      occurredOn: TODAY,
      cycleStatementDate: '2026-11-20',
    });
    expect((await remaining()).map((item) => item[1])).toEqual([10_000, 0, 40_000]);

    await createRepaymentTransaction(db, {
      liabilityAccountId: card.id,
      sourceAccountId: bank.id,
      amountCents: 15_000,
      occurredOn: TODAY,
    });
    expect((await remaining()).map((item) => item[1])).toEqual([0, 0, 35_000]);

    // 编辑未传账期时保持原账期
    const edited = await updateRepaymentTransaction(db, tagged.id, {
      sourceAccountId: bank.id,
      amountCents: 20_000,
      occurredOn: TODAY,
    });
    expect(edited.cycleStatementDate).toBe('2026-11-20');
  });

  it('手续费：改备注不断联、退过款仍可删除还款、改额保留原流水、投资账户不可支出', async () => {
    const card = await account({ category: 'credit', initialBalanceCents: -50_000 });
    const bank = await account();
    const fund = await account({ category: 'investment' });
    const repayment = await createRepaymentTransaction(db, {
      liabilityAccountId: card.id,
      sourceAccountId: bank.id,
      amountCents: 1_000,
      feeCents: 50,
      occurredOn: TODAY,
    });
    const fee = (await db.getFirst<{ id: string; note: string }>(
      'SELECT id, note FROM transactions WHERE fee_of_id = ?',
      [repayment.id]
    ))!;
    expect(fee.note).not.toContain(repayment.id);
    await updateTransaction(db, fee.id, {
      type: 'expense',
      amountCents: 50,
      categoryId: 'cat_exp_other',
      accountId: bank.id,
      toAccountId: null,
      occurredOn: TODAY,
      note: '自己改的备注',
    });
    await createRefundTransaction(db, {
      originalTransactionId: fee.id,
      amountCents: 20,
      accountId: bank.id,
      occurredOn: TODAY,
    });
    await updateRepaymentTransaction(db, repayment.id, {
      sourceAccountId: bank.id,
      amountCents: 1_000,
      occurredOn: TODAY,
      feeCents: 80,
    });
    expect(
      await db.getAll('SELECT id, amount_cents, note FROM transactions WHERE fee_of_id = ?', [
        repayment.id,
      ])
    ).toEqual([{ id: fee.id, amount_cents: 80, note: '自己改的备注' }]);

    await deleteTransaction(db, repayment.id);
    expect(await countTransactions()).toBe(0);
    expect((await getAccountById(db, bank.id))!.balanceCents).toBe(1_000_000);
    expect((await getAccountById(db, card.id))!.balanceCents).toBe(-50_000);

    await expect(
      createRepaymentTransaction(db, {
        liabilityAccountId: card.id,
        sourceAccountId: fund.id,
        amountCents: 100,
        feeCents: 10,
        occurredOn: TODAY,
      })
    ).rejects.toThrow('手续费无法从该账户支出');
  });

  it('升级前的投资账户支出可继续编辑，但不能新建', async () => {
    const fund = await account({ category: 'investment' });
    await db.run(
      `INSERT INTO transactions (id, type, amount_cents, category_id, account_id, occurred_on, created_at, updated_at)
       VALUES ('old', 'expense', 100, 'cat_exp_other', ?, ?, 'x', 'x')`,
      [fund.id, TODAY]
    );
    const input = {
      type: 'expense' as const,
      amountCents: 100,
      categoryId: 'cat_exp_other',
      accountId: fund.id,
      toAccountId: null,
      occurredOn: TODAY,
      note: '补备注',
    };
    expect((await updateTransaction(db, 'old', input)).note).toBe('补备注');
    await expect(createTransaction(db, input)).rejects.toThrow('不支持直接支出');
  });

  it('利息入账后同事务顺延起息日，不会重复入账；未到期存款不能入账', async () => {
    const lent = await account({
      category: 'lent',
      interestRateBp: 1000,
      interestStartDate: '2025-01-01',
    });
    await settleAccountBalance(db, lent.id, 1_100_000, { interestPosting: true });
    const posted = (await getAccountById(db, lent.id))!;
    expect(posted.interestStartDate).toBe(shiftIsoDate(getTodayIsoDate(), 1));
    expect(
      computeDailySimpleInterestCents({
        balanceCents: posted.balanceCents,
        kind: 'lent',
        flows: await getAccountBalanceFlows(db, lent.id),
        interestRateBp: posted.interestRateBp,
        interestStartDate: posted.interestStartDate,
        asOfIso: getTodayIsoDate(),
      })
    ).toBe(0);

    const deposit = await account({
      category: 'investment',
      interestRateBp: 300,
      depositTermMonths: 12,
      depositStartDate: getTodayIsoDate(),
    });
    await expect(
      settleAccountBalance(db, deposit.id, 1_030_000, { interestPosting: true })
    ).rejects.toThrow('尚未到期');
    expect((await getAccountById(db, deposit.id))!.balanceCents).toBe(1_000_000);
  });

  it('一个借出账户可对应多人，子账合计恒等于账户余额', async () => {
    const bank = await account();
    const lent = await account({
      category: 'lent',
      name: '借出',
      initialBalanceCents: 5_000,
      counterparty: '张三',
    });
    const transfer = (from: string, to: string, amountCents: number, counterparty?: string) =>
      createTransaction(db, {
        type: 'transfer',
        amountCents,
        categoryId: null,
        accountId: from,
        toAccountId: to,
        occurredOn: TODAY,
        counterparty,
      });
    await transfer(bank.id, lent.id, 20_000, '李四');
    await transfer(bank.id, lent.id, 1_000);
    await transfer(lent.id, bank.id, 8_000, '李四');
    const fresh = (await getAccountById(db, lent.id))!;
    const parties = await getCounterpartyBreakdown(db, fresh);
    expect(parties).toEqual([
      { counterparty: '李四', balanceCents: 12_000 },
      { counterparty: '张三', balanceCents: 6_000 },
    ]);
    expect(parties.reduce((sum, item) => sum + item.balanceCents, 0)).toBe(fresh.balanceCents);
  });

  it('至少保留一个能记支出的账户：只剩借出与投资时拒绝删除', async () => {
    await account({ category: 'lent', name: '借出' });
    await account({ category: 'investment', name: '基金' });
    const wallet = (await listAccounts(db)).find((acc) => acc.templateType === 'funds')!;
    await expect(deleteAccountWithTransactions(db, wallet.id)).rejects.toThrow('至少需要保留一个可选账户');
  });

  it('日志可复现：只改备注 / 图标能看出变化，批量与删户完整保留明细', async () => {
    const bank = await account();
    const tx = await expense(bank.id, 100, TODAY);
    await updateTransaction(db, tx.id, {
      type: 'expense',
      amountCents: 100,
      categoryId: 'cat_exp_other',
      accountId: bank.id,
      toAccountId: null,
      occurredOn: TODAY,
      note: '新备注',
    });
    expect(lastLog().data).toMatchObject({ before: { note: '' }, after: { note: '新备注' } });

    await updateAccount(db, bank.id, { ...bank, icon: 'card-outline', note: '备注' });
    expect(lastLog().data).toMatchObject({
      before: { icon: 'wallet-outline', note: '' },
      after: { icon: 'card-outline', note: '备注' },
    });

    await createTransactionsBatch(
      db,
      Array.from({ length: 30 }, (_, i) => ({
        type: 'expense' as const,
        amountCents: 100 + i,
        categoryId: 'cat_exp_other',
        accountId: bank.id,
        toAccountId: null,
        occurredOn: TODAY,
      }))
    );
    expect(lastLog().data?.after).toHaveLength(30);

    await deleteAccountWithTransactions(db, bank.id);
    expect(lastLog().data?.removedTransactions).toHaveLength(31);
    expect(JSON.stringify(getDiagnosticEntries())).not.toContain('[Truncated]');
  });

  it('日志可复现：校验失败留痕并带原始输入，分类带前后状态', async () => {
    const failures: [string, () => Promise<unknown>][] = [
      ['transaction_created_failed', () => expense('acc_wallet', 0, TODAY)],
      ['transactions_batched_failed', () => createTransactionsBatch(db, [])],
      [
        'category_created_failed',
        () => createCategory(db, { name: '', type: 'expense', icon: 'x', color: '#017853' }),
      ],
      ['fixed_expense_posted_failed', () => postFixedExpensePlan(db, 'missing')],
    ];
    for (const [event, run] of failures) {
      await expect(run()).rejects.toThrow();
      expect(lastLog()).toMatchObject({ level: 'error', event });
      expect(lastLog().data).toHaveProperty('input');
    }

    const category = await createCategory(db, {
      name: '旧名',
      type: 'expense',
      icon: 'pricetag-outline',
      color: '#017853',
    });
    await updateCategory(db, category.id, {
      name: '新名',
      icon: 'cart-outline',
      color: '#059669',
    });
    expect(lastLog().data).toMatchObject({
      before: { category: { name: '旧名', icon: 'pricetag-outline' } },
      after: { category: { name: '新名', icon: 'cart-outline' } },
    });
    await archiveCategory(db, category.id);
    expect(lastLog()).toMatchObject({ level: 'warn', event: 'category_archived' });
    expect(lastLog().data).toMatchObject({ after: { category: { isArchived: true } } });
  });

  it('周期入账原子且只记一条日志：标记失败时流水一并回滚，重启不重复', async () => {
    const bank = await account();
    const plan = await fixedPlan(bank.id);
    const failing: SqlExecutor = {
      ...db,
      withTransaction: (task) =>
        db.withTransaction((tx) =>
          task({
            ...tx,
            withTransaction: tx.withTransaction.bind(tx),
            run: async (sql, params) => {
              if (sql.includes('app_settings')) {
                throw new Error('模拟中断');
              }
              return tx.run(sql, params);
            },
          })
        ),
    };
    await expect(postFixedExpensePlan(failing, plan.id, TODAY)).rejects.toThrow('模拟中断');
    expect(await countTransactions()).toBe(0);
    expect(lastLog().event).toBe('fixed_expense_posted_failed');

    const before = getDiagnosticEntries().length;
    expect(await processAutoDueRecurringPlans(db, TODAY)).toEqual({ postedCount: 1 });
    expect(await processAutoDueRecurringPlans(db, TODAY)).toEqual({ postedCount: 0 });
    expect(await countTransactions()).toBe(1);
    expect(getDiagnosticEntries().slice(before).map((e) => e.event)).toEqual([
      'fixed_expense_posted',
    ]);
  });

  it('报销核销原子且只记一条日志', async () => {
    const bank = await account();
    const spent = await expense(bank.id, 5_000, TODAY);
    await markExpenseForReimbursement(db, { transactionId: spent.id });
    const before = getDiagnosticEntries().length;
    await settleReimbursement(db, {
      transactionId: spent.id,
      amountCents: 5_000,
      accountId: bank.id,
      mode: 'refund',
      occurredOn: TODAY,
    });
    expect(getDiagnosticEntries().slice(before).map((e) => e.event)).toEqual([
      'reimbursement_settled',
    ]);
    expect((await getAccountById(db, bank.id))!.balanceCents).toBe(1_000_000);
  });

  it('清空账本连同引用配置一并清除，只记一条日志', async () => {
    const bank = await account();
    await fixedPlan(bank.id);
    await setAppSetting(db, 'budget_config_v1', '{"enabled":true}');
    const before = getDiagnosticEntries().length;
    await resetDatabase(db);
    expect(await getAppSetting(db, 'recurring_plans_v1')).toBeNull();
    expect(await getAppSetting(db, 'budget_config_v1')).toBeNull();
    expect(getDiagnosticEntries().slice(before).map((e) => e.event)).toEqual(['database_reset']);
    expect(await listAccounts(db)).toHaveLength(1);
  });

  it('备份往返完整：手续费关联、账期、对方与超长配置均不丢', async () => {
    const card = await account({ category: 'credit', statementDay: 20, initialBalanceCents: -50_000 });
    const bank = await account();
    const lent = await account({ category: 'lent', name: '借出' });
    await createRepaymentTransaction(db, {
      liabilityAccountId: card.id,
      sourceAccountId: bank.id,
      amountCents: 1_000,
      feeCents: 50,
      occurredOn: TODAY,
      cycleStatementDate: '2026-11-20',
    });
    const fee = (await db.getFirst<{ id: string }>(
      'SELECT id FROM transactions WHERE fee_of_id IS NOT NULL'
    ))!;
    await createRefundTransaction(db, {
      originalTransactionId: fee.id,
      amountCents: 10,
      accountId: bank.id,
      occurredOn: TODAY,
    });
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 500,
      categoryId: null,
      accountId: bank.id,
      toAccountId: lent.id,
      occurredOn: TODAY,
      counterparty: '李四',
    });
    const huge = JSON.stringify(
      Array.from({ length: 3_000 }, (_, i) => ({ transactionId: `tx_${i}`, note: 'x'.repeat(200) }))
    );
    expect(huge.length).toBeGreaterThan(400_000);
    await setAppSetting(db, 'reimbursement_records_v1', huge);

    const exported = await generateLedgerExport(db);
    const validated = parseAndValidateFullBackup(exported.content);
    expect(validated.checksumMatched).toBe(true);

    const other = createNodeTestDatabase(':memory:');
    try {
      await initializeSchema(other.db);
      await seedDefaultData(other.db);
      await importFullLedgerBackup(other.db, validated.payload);
      const again = JSON.parse((await generateLedgerExport(other.db)).content);
      const first = JSON.parse(exported.content);
      expect(again.accounts).toEqual(first.accounts);
      const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
      expect(again.transactions.sort(byId)).toEqual(first.transactions.sort(byId));
      expect(again.settings.appSettings.reimbursement_records_v1).toBe(huge);
    } finally {
      other.close();
    }
  });

  it('旧备份（v6）中的手续费按备注补建关联', async () => {
    const card = await account({ category: 'credit', initialBalanceCents: -50_000 });
    const bank = await account();
    const repayment = await createRepaymentTransaction(db, {
      liabilityAccountId: card.id,
      sourceAccountId: bank.id,
      amountCents: 1_000,
      feeCents: 50,
      occurredOn: TODAY,
    });
    const legacy = JSON.parse((await generateLedgerExport(db)).content);
    legacy.schemaVersion = 6;
    for (const tx of legacy.transactions) {
      if (tx.feeOfId) {
        tx.note = `还款手续费 0.50（还款#${repayment.id}）`;
      }
      delete tx.feeOfId;
      delete tx.cycleStatementDate;
      delete tx.counterparty;
    }
    const { payload } = parseAndValidateFullBackup(JSON.stringify(legacy));
    const fee = payload.transactions.find((tx) => tx.type === 'expense')!;
    expect(fee).toMatchObject({ feeOfId: repayment.id, note: '还款手续费', counterparty: '' });
  });
});
