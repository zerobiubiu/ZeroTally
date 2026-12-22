import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { adjustAccountBalance, createAccount, getAccountById } from '../accounts/service';
import { getCurrencySettings, setManualExchangeRate } from '../currency/service';
import { createTransaction, getAllLedger, updateTransactionExchangeRate } from '../transactions/service';
import { serializeLedgerToJson } from './formatter';
import {
  generateLedgerExport,
  importFullLedgerBackup,
  parseAndValidateFullBackup,
} from './service';
import type { LedgerExportPayload } from './types';

describe('多货币备份导出与恢复（真实 SQLite）', () => {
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

  async function buildMultiCurrencyLedger() {
    const usd = await createAccount(db, {
      name: '美元卡',
      category: 'bank',
      currency: 'USD',
      initialBalanceCents: 100000,
      icon: 'card-outline',
      color: '#0284C7',
    });
    await adjustAccountBalance(db, DEFAULT_WALLET_ACCOUNT_ID, 100000);
    const expense = await createTransaction(db, {
      type: 'expense',
      amountCents: 1000,
      categoryId: 'cat_exp_food',
      accountId: usd.id,
      toAccountId: null,
      occurredOn: '2026-12-21',
      note: '美元午餐',
      exchangeRate: 7.1,
    });
    await updateTransactionExchangeRate(db, expense.id, 7.5);
    const transfer = await createTransaction(db, {
      type: 'transfer',
      amountCents: 2000,
      categoryId: null,
      accountId: usd.id,
      toAccountId: DEFAULT_WALLET_ACCOUNT_ID,
      occurredOn: '2026-12-21',
      exchangeRate: 7.0,
      toAmountMinor: 14100,
    });
    return { usd, expense, transfer };
  }

  it('完整导出并恢复账户币种、交易汇率快照与跨币种对端金额，统计口径保持', async () => {
    const { usd, expense, transfer } = await buildMultiCurrencyLedger();
    const beforeLedger = await getAllLedger(db);
    const artifact = await generateLedgerExport(db);
    const validated = parseAndValidateFullBackup(artifact.content);
    expect(validated.checksumMatched).toBe(true);

    const exportedAccount = validated.payload.accounts.find((acc) => acc.id === usd.id);
    expect(exportedAccount?.currency).toBe('USD');
    const exportedExpense = validated.payload.transactions.find((tx) => tx.id === expense.id);
    expect(exportedExpense).toMatchObject({
      currency: 'USD',
      exchangeRate: 7.5,
      baseAmountMinor: 7500,
      toAmountMinor: null,
    });
    const exportedTransfer = validated.payload.transactions.find((tx) => tx.id === transfer.id);
    expect(exportedTransfer).toMatchObject({
      currency: 'USD',
      exchangeRate: 7.0,
      baseAmountMinor: 14000,
      toAmountMinor: 14100,
    });
    expect(validated.payload.currency).toBe('CNY');

    await importFullLedgerBackup(db, validated.payload);
    expect((await getCurrencySettings(db)).effectiveRates.USD).toBeCloseTo(1 / 7.2, 10);
    expect((await getAccountById(db, usd.id))?.currency).toBe('USD');
    expect((await getAccountById(db, usd.id))?.balanceCents).toBe(97000);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(
      100000 + 14100
    );
    const afterLedger = await getAllLedger(db);
    expect(afterLedger.summary).toEqual(beforeLedger.summary);
    const afterItems = afterLedger.sections.flatMap((section) => section.items);
    const afterExpense = afterItems.find((tx) => tx.id === expense.id);
    expect(afterExpense).toMatchObject({
      currency: 'USD',
      accountCurrency: 'USD',
      exchangeRate: 7.5,
      baseAmountMinor: 7500,
    });
    const afterTransfer = afterItems.find((tx) => tx.id === transfer.id);
    expect(afterTransfer?.toAmountMinor).toBe(14100);
  });

  it('兼容旧版备份：缺少币种/汇率字段时按 CNY 与 amountCents 回填并可导入', async () => {
    await adjustAccountBalance(db, DEFAULT_WALLET_ACCOUNT_ID, 50000);
    await createTransaction(db, {
      type: 'expense',
      amountCents: 12000,
      categoryId: 'cat_exp_food',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-12-21',
    });
    const artifact = await generateLedgerExport(db);
    const validated = parseAndValidateFullBackup(artifact.content);
    const legacy = JSON.parse(serializeLedgerToJson(validated.payload)) as Record<string, unknown>;
    legacy.schemaVersion = 8;
    delete legacy.integrity;
    for (const acc of legacy.accounts as Record<string, unknown>[]) {
      delete acc.currency;
    }
    for (const tx of legacy.transactions as Record<string, unknown>[]) {
      delete tx.currency;
      delete tx.exchangeRate;
      delete tx.baseAmountMinor;
      delete tx.toAmountMinor;
    }
    const legacyValidated = parseAndValidateFullBackup(JSON.stringify(legacy));
    expect(legacyValidated.checksumMatched).toBe(false);
    expect(legacyValidated.payload.accounts[0]?.currency).toBe('CNY');
    expect(legacyValidated.payload.transactions[0]).toMatchObject({
      currency: 'CNY',
      exchangeRate: 1,
      baseAmountMinor: 12000,
      toAmountMinor: null,
    });

    const imported = await importFullLedgerBackup(
      db,
      legacyValidated.payload as LedgerExportPayload
    );
    expect(imported.transactionCount).toBe(1);
    expect((await getAllLedger(db)).summary.expenseCents).toBe(12000);
  });
});
