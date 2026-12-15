import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../../db/node-test-client';
import { initializeSchema } from '../../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../../db/seed';
import type { SqlExecutor } from '../../../db/types';
import { MAX_AMOUNT_CENTS } from '../../../shared/money/money';
import {
  adjustAccountBalance,
  archiveAccount,
  createAccount,
  getAccountById,
} from '../service';
import { createTransaction, updateTransaction } from '../../transactions/service';
import {
  appendReconciliationRecord,
  createReconciliationRecord,
  filterTransactionsSinceReconciliation,
  isTransactionAfterReconciliation,
  MAX_RECONCILIATION_RECORDS,
  parseReconciliationRecords,
} from './rules';
import {
  getAccountReconciliationData,
  saveAccountReconciliation,
} from './service';

describe('accounts 对账中心：历史规则与账户对账服务', () => {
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

  it('解析历史记录时过滤损坏项、重算差额、去重倒序并截断 300 条', () => {
    const parsed = parseReconciliationRecords(
      JSON.stringify([
        {
          id: 'r1',
          accountId: 'acc_wallet',
          checkedAt: '2026-11-01T10:00:00.000Z',
          bookBalanceCents: 10000,
          actualBalanceCents: 12500,
          deltaCents: 999999,
          note: '  首次对账  ',
        },
        {
          id: 'r2',
          accountId: 'acc_wallet',
          checkedAt: '2026-11-02T10:00:00.000Z',
          bookBalanceCents: 0,
          actualBalanceCents: -2000,
          deltaCents: -2000,
          note: '',
        },
        {
          id: 'r1',
          accountId: 'acc_wallet',
          checkedAt: '2026-11-03T10:00:00.000Z',
          bookBalanceCents: 0,
          actualBalanceCents: 0,
          note: '重复 id',
        },
        { id: 'bad-date', accountId: 'acc_wallet', checkedAt: 'not-date', bookBalanceCents: 0, actualBalanceCents: 0 },
        { id: 'bad-number', accountId: 'acc_wallet', checkedAt: '2026-11-04T00:00:00.000Z', bookBalanceCents: '0', actualBalanceCents: 0 },
      ])
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      id: 'r2',
      deltaCents: -2000,
    });
    expect(parsed[1]).toMatchObject({
      id: 'r1',
      deltaCents: 2500,
      note: '首次对账',
    });
    expect(parseReconciliationRecords('broken')).toEqual([]);

    const many = Array.from({ length: MAX_RECONCILIATION_RECORDS + 5 }, (_, index) => ({
      id: `r_${index}`,
      accountId: 'acc_wallet',
      checkedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
      bookBalanceCents: 0,
      actualBalanceCents: index,
      note: '',
    }));
    const capped = parseReconciliationRecords(JSON.stringify(many));
    expect(capped).toHaveLength(MAX_RECONCILIATION_RECORDS);
    expect(capped[0]!.id).toBe(`r_${MAX_RECONCILIATION_RECORDS + 4}`);
  });

  it('创建记录校验余额上限并重算差额；追加记录按时间倒序去重', () => {
    expect(() =>
      createReconciliationRecord({
        id: 'r',
        accountId: 'acc_wallet',
        checkedAt: '2026-11-01T00:00:00.000Z',
        bookBalanceCents: 100,
        actualBalanceCents: MAX_AMOUNT_CENTS + 1,
        note: '',
      })
    ).toThrow();
    expect(() =>
      createReconciliationRecord({
        id: 'r',
        accountId: ' ',
        checkedAt: '2026-11-01T00:00:00.000Z',
        bookBalanceCents: 100,
        actualBalanceCents: 0,
        note: '',
      })
    ).toThrow('缺少对账账户');
    expect(() =>
      createReconciliationRecord({
        id: 'r',
        accountId: 'acc_wallet',
        checkedAt: '2026-11-01T00:00:00.000Z',
        bookBalanceCents: 100,
        actualBalanceCents: 0,
        note: 'x'.repeat(81),
      })
    ).toThrow('不能超过 80 个字符');

    const record = createReconciliationRecord({
      id: 'r1',
      accountId: 'acc_wallet',
      checkedAt: '2026-11-01T00:00:00.000Z',
      bookBalanceCents: 10000,
      actualBalanceCents: 7500,
      note: ' 现金盘点 ',
    });
    expect(record).toMatchObject({ deltaCents: -2500, note: '现金盘点' });
    const replaced = appendReconciliationRecord([record], { ...record, actualBalanceCents: 8000, deltaCents: -2000 });
    expect(replaced).toHaveLength(1);
    expect(replaced[0]!.deltaCents).toBe(-2000);
  });

  it('按上次对账过滤新增/修改流水（含补记历史日期）', () => {
    const last = createReconciliationRecord({
      id: 'r1',
      accountId: 'acc_wallet',
      checkedAt: '2026-11-10T12:00:00.000Z',
      bookBalanceCents: 0,
      actualBalanceCents: 0,
      note: '',
    });
    expect(
      isTransactionAfterReconciliation(
        {
          updatedAt: '2026-11-10T11:00:00.000Z',
          occurredOn: '2026-11-11',
        },
        last
      )
    ).toBe(true);
    // 编辑旧交易只更新 updatedAt：即使发生日期未变也必须纳入差异定位
    expect(
      isTransactionAfterReconciliation(
        {
          updatedAt: '2026-11-10T13:00:00.000Z',
          occurredOn: '2026-10-01',
        },
        last
      )
    ).toBe(true);
    expect(
      isTransactionAfterReconciliation(
        {
          updatedAt: '2026-11-10T11:00:00.000Z',
          occurredOn: '2026-11-10',
        },
        last
      )
    ).toBe(false);
    expect(
      filterTransactionsSinceReconciliation(
        [
          {
            id: 'a',
            updatedAt: '2026-11-10T11:00:00.000Z',
            occurredOn: '2026-11-10',
          },
          {
            id: 'b',
            updatedAt: '2026-10-01T00:00:00.000Z',
            occurredOn: '2026-11-20',
          },
        ],
        last
      ).map((item) => item.id)
    ).toEqual(['b']);
    expect(
      filterTransactionsSinceReconciliation(
        [
          {
            id: 'a',
            updatedAt: '2026-10-01T00:00:00.000Z',
            occurredOn: '2026-10-01',
          },
          {
            id: 'b',
            updatedAt: '2026-10-01T00:00:00.000Z',
            occurredOn: '2026-10-01',
          },
        ],
        null
      )
    ).toHaveLength(2);
  });

  it('服务层：保存对账不改账户余额，读取历史与对账后变化，归档账户拒绝对账', async () => {
    await adjustAccountBalance(db, DEFAULT_WALLET_ACCOUNT_ID, 50_000);
    const oldTx = await createTransaction(db, {
      type: 'expense',
      amountCents: 1000,
      categoryId: 'cat_exp_food',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-10-01',
      note: '旧流水',
    });
    const saved = await saveAccountReconciliation(db, {
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      actualBalanceCents: 47_000,
      note: '盘点现金',
    });
    expect(saved.record).toMatchObject({
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      bookBalanceCents: 49_000,
      actualBalanceCents: 47_000,
      deltaCents: -2000,
      note: '盘点现金',
    });
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(49_000);

    const dataBefore = await getAccountReconciliationData(db, DEFAULT_WALLET_ACCOUNT_ID);
    expect(dataBefore?.history).toHaveLength(1);
    expect(dataBefore?.latest?.id).toBe(saved.record.id);
    expect(dataBefore?.changedSinceLastCheck).toEqual([]);

    // 编辑一条对账前已存在的旧日期流水：createdAt/occurredOn 都未变化
    await updateTransaction(db, oldTx.id, {
      type: 'expense',
      amountCents: 1500,
      categoryId: 'cat_exp_food',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-10-01',
      note: '修改旧流水',
    });
    const dataAfterEdit = await getAccountReconciliationData(db, DEFAULT_WALLET_ACCOUNT_ID);
    expect(dataAfterEdit?.changedCount).toBe(1);
    expect(dataAfterEdit?.changedSinceLastCheck[0]).toMatchObject({
      id: oldTx.id,
      amountCents: 1500,
      occurredOn: '2026-10-01',
    });

    await createTransaction(db, {
      type: 'expense',
      amountCents: 2000,
      categoryId: 'cat_exp_food',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2099-01-01',
      note: '未来补记',
    });
    const dataAfter = await getAccountReconciliationData(db, DEFAULT_WALLET_ACCOUNT_ID);
    expect(dataAfter?.changedCount).toBe(2);
    expect(dataAfter?.changedSinceLastCheck[0]).toMatchObject({
      amountCents: 2000,
      occurredOn: '2099-01-01',
    });

    expect(await getAccountReconciliationData(db, 'missing')).toBeNull();
    await expect(
      saveAccountReconciliation(db, { accountId: 'missing', actualBalanceCents: 0 })
    ).rejects.toThrow('账户不存在');

    await createAccount(db, {
      name: '备用卡',
      category: 'bank',
      initialBalanceCents: 0,
      includeInTotalAssets: true,
      includeInNetWorth: true,
      isSelectable: true,
      icon: 'card-outline',
      color: '#0284C7',
    });
    await archiveAccount(db, DEFAULT_WALLET_ACCOUNT_ID);
    await expect(
      saveAccountReconciliation(db, {
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        actualBalanceCents: 0,
      })
    ).rejects.toThrow('已归档账户不可对账');
  });
});
