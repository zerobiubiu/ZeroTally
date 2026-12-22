import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { createAccount, getAccountById } from '../accounts/service';
import { getBudgetConfig, saveBudgetConfig } from '../budgets/repository';
import { createTransaction, getMonthlyLedger } from '../transactions/service';
import {
  clearManualExchangeRate,
  getCurrencySettings,
  refreshExchangeRates,
  setBaseCurrency,
  setManualExchangeRate,
} from './service';

describe('多货币设置服务（真实 SQLite）', () => {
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

  it('手动覆盖汇率优先于自动缓存并可恢复自动', async () => {
    const initial = await getCurrencySettings(db);
    expect(initial.baseCurrency).toBe('CNY');

    const manual = await setManualExchangeRate(db, 'USD', 7.2);
    expect(manual.manualCurrencies).toContain('USD');
    expect(manual.effectiveRates.USD).toBeCloseTo(1 / 7.2, 10);

    const refreshed = await refreshExchangeRates(db, {
      force: true,
      nowMs: Date.UTC(2026, 11, 21, 8, 0, 0),
      fetchImpl: async () =>
        ({
          ok: true,
          json: async () => ({
            result: 'success',
            base_code: 'CNY',
            rates: { USD: 0.14, JPY: 20, EUR: 0.12 },
          }),
        }) as Response,
    });
    expect(refreshed.refreshed).toBe(true);
    expect(refreshed.settings.effectiveRates.JPY).toBeCloseTo(20, 10);
    expect(refreshed.settings.effectiveRates.USD).toBeCloseTo(1 / 7.2, 10);

    const cleared = await clearManualExchangeRate(db, 'USD');
    expect(cleared.manualCurrencies).not.toContain('USD');
    expect(cleared.effectiveRates.USD).toBeCloseTo(0.14, 10);
  });

  it('刷新失败保留已有缓存并返回错误（离线可用）', async () => {
    const result = await refreshExchangeRates(db, {
      force: true,
      fetchImpl: async () => {
        throw new Error('network offline');
      },
    });
    expect(result.refreshed).toBe(false);
    expect(result.error).toContain('network offline');
    expect((await getCurrencySettings(db)).baseCurrency).toBe('CNY');
  });

  it('切换基准货币原子换算历史交易快照、汇率表与预算，账户原币余额不变', async () => {
    await setManualExchangeRate(db, 'USD', 7.2);
    const usdAccount = await createAccount(db, {
      name: '美元卡',
      category: 'bank',
      currency: 'USD',
      initialBalanceCents: 0,
      icon: 'card-outline',
      color: '#0284C7',
    });
    const cnyTx = await createTransaction(db, {
      type: 'expense',
      amountCents: 7200,
      categoryId: 'cat_exp_food',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-12-21',
      note: '人民币支出',
    });
    const usdTx = await createTransaction(db, {
      type: 'expense',
      amountCents: 1000,
      categoryId: 'cat_exp_food',
      accountId: usdAccount.id,
      toAccountId: null,
      occurredOn: '2026-12-21',
      note: '美元支出',
    });
    expect(cnyTx.baseAmountMinor).toBe(7200);
    expect(usdTx.baseAmountMinor).toBe(7200);

    const baseBudget = await getBudgetConfig(db);
    await saveBudgetConfig(db, {
      ...baseBudget,
      enabled: true,
      monthlyTotalCents: 7200,
      categoryBudgetsCents: { cat_exp_food: 3600 },
    });

    const switched = await setBaseCurrency(db, 'USD');
    expect(switched.baseCurrency).toBe('USD');
    expect(switched.effectiveRates.USD).toBe(1);
    expect(switched.effectiveRates.CNY).toBeCloseTo(7.2, 10);

    const cnyLedger = await getMonthlyLedger(db, '2026-12');
    expect(cnyLedger.summary.expenseCents).toBe(2000);
    const cnyDetail = await db.getFirst<{
      exchange_rate: number;
      base_amount_minor: number;
    }>('SELECT exchange_rate, base_amount_minor FROM transactions WHERE id = ?', [cnyTx.id]);
    expect(cnyDetail?.exchange_rate).toBeCloseTo(1 / 7.2, 10);
    expect(cnyDetail?.base_amount_minor).toBe(1000);
    const usdDetail = await db.getFirst<{
      exchange_rate: number;
      base_amount_minor: number;
    }>('SELECT exchange_rate, base_amount_minor FROM transactions WHERE id = ?', [usdTx.id]);
    expect(usdDetail?.exchange_rate).toBe(1);
    expect(usdDetail?.base_amount_minor).toBe(1000);

    const budget = await getBudgetConfig(db);
    expect(budget.enabled).toBe(true);
    expect(budget.monthlyTotalCents).toBe(1000);
    expect(budget.categoryBudgetsCents.cat_exp_food).toBe(500);

    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(-7200);
    expect((await getAccountById(db, usdAccount.id))?.balanceCents).toBe(-1000);
  });
});
