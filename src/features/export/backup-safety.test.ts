import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { adjustAccountBalance, getAccountById } from '../accounts/service';
import {
  __resetAutoBackupStateForTests,
  clearAutoBackupPending,
  getAutoBackupGeneration,
  hasAutoBackupPending,
  markAutoBackupPending,
  runAutoCloudBackupIfNeeded,
  suppressAutoCloudBackup,
} from '../cloud-backup/service';
import { createTransaction } from '../transactions/service';
import {
  clearLedgerRollbackSnapshot,
  getLedgerRollbackInfo,
  readLedgerRollbackPayload,
  saveLedgerRollbackSnapshot,
} from './rollback';
import {
  generateLedgerExport,
  importFullLedgerBackup,
  parseAndValidateFullBackup,
  restoreLedgerRollback,
} from './service';

describe('export 安全回滚点与自动云备份防回传', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    __resetAutoBackupStateForTests();
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    close();
  });

  it('覆盖导入前保存本机回滚点，一键恢复可来回切换且不改写云端', async () => {
    await adjustAccountBalance(db, DEFAULT_WALLET_ACCOUNT_ID, 100_000);
    await createTransaction(db, {
      type: 'expense',
      amountCents: 2500,
      categoryId: 'cat_exp_food',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-11-10',
    });
    const stateA = parseAndValidateFullBackup((await generateLedgerExport(db)).content);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(97_500);

    // 当前账本推进到状态 B
    await createTransaction(db, {
      type: 'expense',
      amountCents: 5000,
      categoryId: 'cat_exp_other',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-11-11',
    });
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(92_500);
    expect(await getLedgerRollbackInfo(db)).toBeNull();

    // 导入状态 A：覆盖前自动保存 B 为回滚点
    await importFullLedgerBackup(db, stateA.payload);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(97_500);
    const rollbackInfo = await getLedgerRollbackInfo(db);
    expect(rollbackInfo).not.toBeNull();
    expect(rollbackInfo?.accountCount).toBeGreaterThan(0);
    expect(rollbackInfo?.transactionCount).toBe(2);
    expect(await readLedgerRollbackPayload(db)).toContain('version');

    // 恢复到 B：恢复前把 A 再保存为回滚点，可再次切换
    await restoreLedgerRollback(db);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(92_500);
    const toggledInfo = await getLedgerRollbackInfo(db);
    expect(toggledInfo?.transactionCount).toBe(1);

    await restoreLedgerRollback(db);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(97_500);

    await clearLedgerRollbackSnapshot(db);
    expect(await getLedgerRollbackInfo(db)).toBeNull();
    await expect(restoreLedgerRollback(db)).rejects.toThrow('没有可恢复的本机回滚点');
  });

  it('回滚快照保存/清除幂等且显式允许超大跳过', async () => {
    const first = await saveLedgerRollbackSnapshot(db, new Date('2026-11-30T00:00:00.000Z'));
    expect(first.saved).toBe(true);
    expect(await getLedgerRollbackInfo(db)).toMatchObject({
      exportedAt: '2026-11-30T00:00:00.000Z',
      transactionCount: 0,
    });

    const second = await saveLedgerRollbackSnapshot(
      db,
      new Date('2026-12-01T00:00:00.000Z'),
      { allowSkipOversize: true }
    );
    expect(second.saved).toBe(true);
    expect((await getLedgerRollbackInfo(db))?.exportedAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('自动云备份代际：静默恢复后旧定时任务失效且不清除待备份令牌', async () => {
    await markAutoBackupPending(db);
    expect(await hasAutoBackupPending(db)).toBe(true);
    const staleGeneration = getAutoBackupGeneration();

    suppressAutoCloudBackup(20_000);
    const freshGeneration = getAutoBackupGeneration();
    expect(freshGeneration).toBeGreaterThan(staleGeneration);
    // 抑制期内不再标记新的待备份
    await clearAutoBackupPending(db);
    await markAutoBackupPending(db);
    expect(await hasAutoBackupPending(db)).toBe(false);

    let fetchCalls = 0;
    const outcome = await runAutoCloudBackupIfNeeded(db, {
      generation: staleGeneration,
      fetchFn: (async () => {
        fetchCalls += 1;
        return new Response('should not be called', { status: 500 });
      }) as typeof fetch,
    });
    expect(outcome).toEqual({ results: [], retryAfterMs: null });
    expect(fetchCalls).toBe(0);
    expect(getAutoBackupGeneration()).toBeGreaterThan(freshGeneration);
  });
});
