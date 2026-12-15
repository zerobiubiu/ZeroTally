import type { SqlExecutor } from '../../db/types';
import { getAppSetting } from '../settings/repository';
import { MAX_BACKUP_BYTES, utf8ByteLength } from './limits';
import { buildPlainLedgerBackup } from './snapshot';

/** 覆盖恢复与清空前的本机安全回滚点，只存本机 app_settings，永不进入导出白名单。 */
export const LEDGER_ROLLBACK_SETTING_KEY = 'ledger_rollback_v1';
export const LEDGER_ROLLBACK_META_KEY = 'ledger_rollback_meta_v1';

export interface LedgerRollbackInfo {
  exportedAt: string;
  accountCount: number;
  transactionCount: number;
}

function parseRollbackMeta(raw: string | null): LedgerRollbackInfo | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed.exportedAt !== 'string' ||
      typeof parsed.accountCount !== 'number' ||
      typeof parsed.transactionCount !== 'number'
    ) {
      return null;
    }
    return {
      exportedAt: parsed.exportedAt,
      accountCount: parsed.accountCount,
      transactionCount: parsed.transactionCount,
    };
  } catch {
    return null;
  }
}

/**
 * 在替换账本前把当前完整数据快照写入同一事务，供用户一键恢复上一步。
 * allowSkipOversize 用于显式清空账本：超大账本不阻断用户主动清空，但导入路径强制保存。
 */
export async function saveLedgerRollbackSnapshot(
  db: SqlExecutor,
  now: Date = new Date(),
  options?: { allowSkipOversize?: boolean }
): Promise<{ saved: boolean }> {
  const snapshot = await buildPlainLedgerBackup(db, now);
  if (utf8ByteLength(snapshot.content) > MAX_BACKUP_BYTES) {
    if (options?.allowSkipOversize) {
      await clearLedgerRollbackSnapshot(db);
      return { saved: false };
    }
    throw new Error('当前账本快照超过 50 MiB 安全上限，未执行覆盖操作；请先精简数据或导出到本地');
  }
  await db.run(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [LEDGER_ROLLBACK_SETTING_KEY, snapshot.content, now.toISOString()]
  );
  const meta: LedgerRollbackInfo = {
    exportedAt: now.toISOString(),
    accountCount: snapshot.accountCount,
    transactionCount: snapshot.transactionCount,
  };
  await db.run(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [LEDGER_ROLLBACK_META_KEY, JSON.stringify(meta), now.toISOString()]
  );
  return { saved: true };
}

export async function clearLedgerRollbackSnapshot(db: SqlExecutor): Promise<void> {
  await db.run('DELETE FROM app_settings WHERE key IN (?, ?)', [
    LEDGER_ROLLBACK_SETTING_KEY,
    LEDGER_ROLLBACK_META_KEY,
  ]);
}

export async function getLedgerRollbackInfo(db: SqlExecutor): Promise<LedgerRollbackInfo | null> {
  const meta = parseRollbackMeta(await getAppSetting(db, LEDGER_ROLLBACK_META_KEY));
  if (!meta) return null;
  const raw = await getAppSetting(db, LEDGER_ROLLBACK_SETTING_KEY);
  return raw ? meta : null;
}

export async function readLedgerRollbackPayload(db: SqlExecutor): Promise<string | null> {
  return getAppSetting(db, LEDGER_ROLLBACK_SETTING_KEY);
}
