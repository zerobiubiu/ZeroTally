import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../../db/node-test-client';
import { initializeSchema } from '../../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../../db/seed';
import type { SqlExecutor } from '../../../db/types';
import { adjustAccountBalance, createAccount, getAccountById } from '../../accounts/service';
import { setManualExchangeRate } from '../../currency/service';
import { setRefundAccountingMode } from '../../settings/repository';
import {
  createRefundTransaction,
  createRepaymentTransaction,
  createTransaction,
  getMonthlyLedger,
  searchTransactions,
  updateTransactionExchangeRate,
} from '../service';

describe('多货币交易、转账、退款、还款与汇率快照（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
    await setManualExchangeRate(db, 'USD', 7.2);
  });

  afterEach(() => {
    close();
  });

  async function createUsdAccount(name: string, initialBalanceCents = 0) {
    return createAccount(db, {
      name,
      category: 'bank',
      currency: 'USD',
      initialBalanceCents,
      icon: 'card-outline',
      color: '#0284C7',
    });
  }

  it('支出按账户币种记账并保存交易时汇率快照，可手动改汇率重算基准币且不改余额', async () => {
    const usd = await createUsdAccount('美元卡');
    const manual = await createTransaction(db, {
      type: 'expense',
      amountCents: 1000,
      categoryId: 'cat_exp_food',
      accountId: usd.id,
      toAccountId: null,
      occurredOn: '2026-12-21',
      note: '美元午餐',
      exchangeRate: 7.1,
    });
    expect(manual).toMatchObject({
      currency: 'USD',
      exchangeRate: 7.1,
      baseAmountMinor: 7100,
      toAmountMinor: null,
    });
    const auto = await createTransaction(db, {
      type: 'expense',
      amountCents: 500,
      categoryId: 'cat_exp_food',
      accountId: usd.id,
      toAccountId: null,
      occurredOn: '2026-12-21',
      note: '自动汇率',
    });
    expect(auto.exchangeRate).toBeCloseTo(7.2, 10);
    expect(auto.baseAmountMinor).toBe(3600);

    expect((await getAccountById(db, usd.id))?.balanceCents).toBe(-1500);
    expect((await getMonthlyLedger(db, '2026-12')).summary).toMatchObject({
      expenseCents: 10700,
      incomeCents: 0,
      balanceCents: -10700,
    });

    const updated = await updateTransactionExchangeRate(db, manual.id, 7.5);
    expect(updated.exchangeRate).toBe(7.5);
    expect(updated.baseAmountMinor).toBe(7500);
    expect((await getAccountById(db, usd.id))?.balanceCents).toBe(-1500);
    expect((await getMonthlyLedger(db, '2026-12')).summary.expenseCents).toBe(11100);

    // 搜索金额区间按基准币口径匹配，而不是原币 10.00 USD
    expect((await searchTransactions(db, { minAmountCents: 7000, maxAmountCents: 8000 })).items.map((t) => t.id)).toContain(
      manual.id
    );
    expect((await searchTransactions(db, { minAmountCents: 900, maxAmountCents: 1100 })).items).toHaveLength(0);
  });

  it('退款必须与原支出同币种，退款基准币折算进入冲减/收入统计', async () => {
    const usd = await createUsdAccount('美元卡');
    const expense = await createTransaction(db, {
      type: 'expense',
      amountCents: 1000,
      categoryId: 'cat_exp_food',
      accountId: usd.id,
      toAccountId: null,
      occurredOn: '2026-12-01',
      exchangeRate: 7.1,
    });
    await expect(
      createRefundTransaction(db, {
        originalTransactionId: expense.id,
        amountCents: 300,
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        occurredOn: '2026-12-02',
      })
    ).rejects.toThrow('退款入账账户必须与原支出账户使用相同货币');

    const refund = await createRefundTransaction(db, {
      originalTransactionId: expense.id,
      amountCents: 300,
      accountId: usd.id,
      occurredOn: '2026-12-02',
      exchangeRate: 7.2,
    });
    expect(refund).toMatchObject({
      currency: 'USD',
      exchangeRate: 7.2,
      baseAmountMinor: 2160,
    });
    expect((await getAccountById(db, usd.id))?.balanceCents).toBe(-700);

    expect((await getMonthlyLedger(db, '2026-12')).summary).toMatchObject({
      expenseCents: 7100,
      incomeCents: 2160,
    });

    await setRefundAccountingMode(db, 'offset');
    expect((await getMonthlyLedger(db, '2026-12')).summary).toMatchObject({
      expenseCents: 7100 - 2160,
      incomeCents: 0,
      refundCents: 2160,
    });
    expect((await getAccountById(db, usd.id))?.balanceCents).toBe(-700);
  });

  it('跨币种转账支持自动/显式对端金额，同币种对端金额必须一致', async () => {
    const usd = await createUsdAccount('美元卡', 100000);
    const transfer = await createTransaction(db, {
      type: 'transfer',
      amountCents: 1000,
      categoryId: null,
      accountId: usd.id,
      toAccountId: DEFAULT_WALLET_ACCOUNT_ID,
      occurredOn: '2026-12-21',
    });
    expect(transfer).toMatchObject({
      currency: 'USD',
      baseAmountMinor: 7200,
      toAmountMinor: 7200,
    });
    expect(transfer.exchangeRate).toBeCloseTo(7.2, 10);
    expect((await getAccountById(db, usd.id))?.balanceCents).toBe(99000);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(7200);

    const explicit = await createTransaction(db, {
      type: 'transfer',
      amountCents: 1000,
      categoryId: null,
      accountId: usd.id,
      toAccountId: DEFAULT_WALLET_ACCOUNT_ID,
      occurredOn: '2026-12-21',
      exchangeRate: 7.0,
      toAmountMinor: 7100,
    });
    expect(explicit.baseAmountMinor).toBe(7000);
    expect(explicit.toAmountMinor).toBe(7100);
    expect((await getAccountById(db, usd.id))?.balanceCents).toBe(98000);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(14300);

    const cnyCash = await createAccount(db, {
      name: '人民币现金',
      category: 'cash',
      currency: 'CNY',
      initialBalanceCents: 0,
      icon: 'cash-outline',
      color: '#D97706',
    });
    await expect(
      createTransaction(db, {
        type: 'transfer',
        amountCents: 500,
        categoryId: null,
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: cnyCash.id,
        occurredOn: '2026-12-21',
        toAmountMinor: 400,
      })
    ).rejects.toThrow('同币种转账/还款金额必须一致');
  });

  it('跨币种还款按负债账户币种入账，付款账户扣减换算后的对端金额', async () => {
    const usdCredit = await createAccount(db, {
      name: '美元信用卡',
      category: 'credit',
      currency: 'USD',
      initialBalanceCents: -50000,
      icon: 'card-outline',
      color: '#E11D48',
    });
    await adjustAccountBalance(db, DEFAULT_WALLET_ACCOUNT_ID, 100000);
    const repayment = await createRepaymentTransaction(db, {
      liabilityAccountId: usdCredit.id,
      sourceAccountId: DEFAULT_WALLET_ACCOUNT_ID,
      amountCents: 1000,
      exchangeRate: 7.1,
      toAmountMinor: 7000,
      occurredOn: '2026-12-21',
      note: '跨币种还款',
    });
    expect(repayment).toMatchObject({
      type: 'repayment',
      currency: 'USD',
      exchangeRate: 7.1,
      baseAmountMinor: 7100,
      toAmountMinor: 7000,
    });
    expect((await getAccountById(db, usdCredit.id))?.balanceCents).toBe(-49000);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(93000);

    const auto = await createRepaymentTransaction(db, {
      liabilityAccountId: usdCredit.id,
      sourceAccountId: DEFAULT_WALLET_ACCOUNT_ID,
      amountCents: 500,
      occurredOn: '2026-12-21',
    });
    expect(auto.exchangeRate).toBeCloseTo(7.2, 10);
    expect(auto.toAmountMinor).toBe(3600);
    expect((await getAccountById(db, usdCredit.id))?.balanceCents).toBe(-48500);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(89400);
  });
});
