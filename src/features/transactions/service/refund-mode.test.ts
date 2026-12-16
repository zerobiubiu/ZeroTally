import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlExecutor } from '../../../db/types';
import { buildTheme } from '../../../theme/tokens';
import { getAccountById } from '../../accounts/service';
import { setRefundAccountingMode } from '../../settings/repository';
import { buildTransactionRowPresentation } from '../components/transaction-row-presentation';
import {
  createRefundTransaction,
  createTransaction,
  getAccountBalanceFlows,
  getAllLedger,
  getMonthlyLedger,
  getPeriodLedgerPage,
  getYearlyLedger,
  searchTransactions,
} from '../service';
import { createTransactionsTestContext } from './test-helpers';

describe('退款处理切换（真实 SQLite）', () => {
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

  it('跨年、跨账户、分页和搜索均按原单冲减，切回后恢复且不改真实余额及到账流水', async () => {
    const original = await createTransaction(db, {
      type: 'expense',
      amountCents: 10_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2025-12-31',
      note: '预订',
    });
    const refund = await createRefundTransaction(db, {
      originalTransactionId: original.id,
      amountCents: 3_000,
      accountId: 'acc_alipay',
      occurredOn: '2026-01-02',
    });

    const december = await getMonthlyLedger(db, '2025-12');
    const january = await getMonthlyLedger(db, '2026-01');
    expect(december.summary).toMatchObject({ expenseCents: 10_000, incomeCents: 0 });
    expect(january.summary).toMatchObject({ expenseCents: 0, incomeCents: 3_000 });
    expect((await searchTransactions(db, { types: ['income'] })).items[0]?.id).toBe(refund.id);

    await setRefundAccountingMode(db, 'offset');
    const prior = await getYearlyLedger(db, 2025);
    expect(prior.summary).toMatchObject({
      expenseCents: 7_000,
      incomeCents: 0,
      balanceCents: -7_000,
    });
    expect(prior.sections[0]).toMatchObject({ expenseCents: 7_000, incomeCents: 0 });
    const current = await getYearlyLedger(db, 2026);
    expect(current.summary).toMatchObject({
      expenseCents: 0,
      incomeCents: 0,
      refundCents: 3_000,
    });
    expect(current.sections[0]).toMatchObject({ expenseCents: 0, incomeCents: 0 });
    expect(current.sections[0]?.items[0]?.id).toBe(refund.id);

    const page = await getPeriodLedgerPage(db, {
      mode: 'all',
      year: 2026,
      monthKey: '2026-01',
      limit: 1,
      offset: 1,
    });
    expect(page.items[0]).toMatchObject({
      id: original.id,
      amountCents: 10_000,
      refundedCents: 3_000,
    });
    expect(page.summary).toEqual((await getAllLedger(db)).summary);
    expect(page.summary).toMatchObject({
      expenseCents: 7_000,
      incomeCents: 0,
      transactionCount: 2,
    });
    expect(
      await searchTransactions(db, {
        keyword: '预订',
        accountId: 'acc_wechat',
        minAmountCents: 7_000,
        maxAmountCents: 7_000,
      })
    ).toMatchObject({
      totalCount: 1,
      totalExpenseCents: 7_000,
      totalOriginalExpenseCents: 10_000,
      totalRefundCents: 0,
    });
    expect((await searchTransactions(db, { types: ['income'] })).totalCount).toBe(0);
    expect(await searchTransactions(db, { types: ['refund'] })).toMatchObject({
      totalCount: 1,
      totalExpenseCents: 0,
      totalIncomeCents: 0,
      totalRefundCents: 3_000,
    });
    expect((await getAccountById(db, 'acc_wechat'))?.balanceCents).toBe(40_000);
    expect((await getAccountById(db, 'acc_alipay'))?.balanceCents).toBe(3_000);
    expect(await getAccountBalanceFlows(db, 'acc_alipay')).toEqual([
      { occurredOn: '2026-01-02', deltaCents: 3_000 },
    ]);

    await setRefundAccountingMode(db, 'income');
    expect(await getMonthlyLedger(db, '2025-12')).toEqual(december);
    expect(await getMonthlyLedger(db, '2026-01')).toEqual(january);
  });

  it('同日多笔支出仅按 refundOfId 冲减被退款的原单，原日期日小计同步扣减且不按日分摊', async () => {
    const refundedExpense = await createTransaction(db, {
      type: 'expense',
      amountCents: 10_000,
      categoryId: 'cat_exp_food_lunch',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-02-10',
      note: '午餐',
    });
    const untouchedExpense = await createTransaction(db, {
      type: 'expense',
      amountCents: 5_000,
      categoryId: 'cat_exp_transport_metro',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-02-10',
      note: '地铁',
    });
    await createRefundTransaction(db, {
      originalTransactionId: refundedExpense.id,
      amountCents: 3_000,
      accountId: 'acc_alipay',
      occurredOn: '2026-02-18',
      note: '退午餐差价',
    });

    const beforeSwitch = await getMonthlyLedger(db, '2026-02');
    expect(beforeSwitch.summary).toMatchObject({ expenseCents: 15_000, incomeCents: 3_000 });
    expect(beforeSwitch.sections.find((s) => s.occurredOn === '2026-02-10')?.expenseCents).toBe(15_000);

    await setRefundAccountingMode(db, 'offset');
    const ledger = await getMonthlyLedger(db, '2026-02');
    expect(ledger.summary).toMatchObject({
      expenseCents: 12_000,
      incomeCents: 0,
      refundCents: 3_000,
      balanceCents: -12_000,
    });

    const originalDay = ledger.sections.find((s) => s.occurredOn === '2026-02-10')!;
    expect(originalDay).toMatchObject({ expenseCents: 12_000, incomeCents: 0, refundCents: 0 });
    const refundedRow = originalDay.items.find((item) => item.id === refundedExpense.id)!;
    const untouchedRow = originalDay.items.find((item) => item.id === untouchedExpense.id)!;
    expect(refundedRow).toMatchObject({ amountCents: 10_000, refundedCents: 3_000 });
    expect(untouchedRow).toMatchObject({ amountCents: 5_000, refundedCents: 0 });

    // 同日两笔分别显示净额 -70 与 -50，不把退款在当天两笔间摊成 -85 与 -35。
    const theme = buildTheme('light');
    expect(buildTransactionRowPresentation(refundedRow, theme, false).displayAmountText).toBe('-¥70.00');
    expect(buildTransactionRowPresentation(untouchedRow, theme, false).displayAmountText).toBe('-¥50.00');

    // 退款到账日只保留流水核对，不再作为支出或收入重复计入。
    const refundDay = ledger.sections.find((s) => s.occurredOn === '2026-02-18')!;
    expect(refundDay).toMatchObject({ expenseCents: 0, incomeCents: 0, refundCents: 3_000 });
    expect(refundDay.items.map((item) => item.type)).toEqual(['refund']);

    const daySearch = await searchTransactions(db, {
      startDate: '2026-02-10',
      endDate: '2026-02-10',
      types: ['expense'],
    });
    expect(daySearch).toMatchObject({
      totalCount: 2,
      totalExpenseCents: 12_000,
      totalOriginalExpenseCents: 15_000,
      totalRefundCents: 0,
    });
    expect(daySearch.items.find((item) => item.id === refundedExpense.id)).toMatchObject({
      amountCents: 10_000,
      refundedCents: 3_000,
      offsetRefunds: true,
    });

    const foodSearch = await searchTransactions(db, {
      categoryId: 'cat_exp_food',
      types: ['expense'],
    });
    expect(foodSearch).toMatchObject({
      totalCount: 1,
      totalExpenseCents: 7_000,
      totalOriginalExpenseCents: 10_000,
    });
  });
});
