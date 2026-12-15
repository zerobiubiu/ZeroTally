import type { SqlExecutor } from '../../../db/types';
import { logWarn } from '../../../shared/diagnostics/logger';
import { getAppSetting } from '../../settings/repository';
import type { CloudBackupDeps, CloudBackupRunResult } from '../types';
import { getCloudBackupOverview } from './endpoints';
import {
  AUTO_BACKUP_PENDING_KEY,
  clearAutoBackupPending,
  getAutoBackupGeneration,
  hasAutoBackupPending,
  isAutoBackupSuppressed,
  markAutoBackupPending,
  resetAutoBackupSuppressionForTests,
  suppressAutoCloudBackup,
} from './pending-state';
import { backupToAllEnabledEndpoints } from './sync';

export {
  clearAutoBackupPending,
  getAutoBackupGeneration,
  hasAutoBackupPending,
  markAutoBackupPending,
  suppressAutoCloudBackup,
};

/** 自动云备份并发防重入锁 */
let autoBackupInFlight = false;
/** 上次自动云备份触发时间戳（用于冷却保护） */
let lastAutoBackupCompletedAtMs = 0;

const AUTO_BACKUP_COOLDOWN_MS = 60_000;
const AUTO_BACKUP_FAILURE_RETRY_MS = 5 * 60_000;
const AUTO_BACKUP_BUSY_RETRY_MS = 5_000;

/** 自动备份运行结果；retryAfterMs 非空表示仍有未备份的变更，调用方须到点重试 */
export interface AutoBackupOutcome {
  results: CloudBackupRunResult[];
  retryAfterMs: number | null;
}

/** 仅供单元测试重置自动备份内存状态 */
export function __resetAutoBackupStateForTests(): void {
  resetAutoBackupSuppressionForTests();
  autoBackupInFlight = false;
  lastAutoBackupCompletedAtMs = 0;
}

/**
 * 静默自动云备份入口：将单文件 `ZeroTally-auto.json` 滚动同步至全部已启用且就绪的备份点。
 */
export async function runAutoCloudBackupIfNeeded(
  db: SqlExecutor,
  deps?: CloudBackupDeps & { bypassCooldown?: boolean; generation?: number }
): Promise<AutoBackupOutcome> {
  const nowMs = (deps?.now ? deps.now() : new Date()).getTime();
  if (isAutoBackupSuppressed(nowMs)) {
    return { results: [], retryAfterMs: null };
  }
  if (deps?.generation !== undefined && deps.generation !== getAutoBackupGeneration()) {
    return { results: [], retryAfterMs: null };
  }
  if (autoBackupInFlight) {
    return { results: [], retryAfterMs: AUTO_BACKUP_BUSY_RETRY_MS };
  }
  const cooldownLeftMs = lastAutoBackupCompletedAtMs + AUTO_BACKUP_COOLDOWN_MS - nowMs;
  if (!deps?.bypassCooldown && cooldownLeftMs > 0) {
    return { results: [], retryAfterMs: cooldownLeftMs };
  }

  autoBackupInFlight = true;
  try {
    const startGeneration = getAutoBackupGeneration();
    const overview = await getCloudBackupOverview(db, deps);
    if (getAutoBackupGeneration() !== startGeneration) {
      return { results: [], retryAfterMs: null };
    }
    if (overview.readyEndpoints.length === 0) {
      await clearAutoBackupPending(db);
      return { results: [], retryAfterMs: null };
    }

    const token = await getAppSetting(db, AUTO_BACKUP_PENDING_KEY);
    if (getAutoBackupGeneration() !== startGeneration) {
      return { results: [], retryAfterMs: null };
    }
    const results = await backupToAllEnabledEndpoints(db, deps, 'auto', {
      generation: startGeneration,
    });
    // 概览或上传期间若有新变更/恢复/清空，新代际的定时任务负责处理；旧任务不得清掉新令牌
    if (getAutoBackupGeneration() !== startGeneration) {
      return { results: [], retryAfterMs: null };
    }
    lastAutoBackupCompletedAtMs = (deps?.now ? deps.now() : new Date()).getTime();
    if (results.some((result) => !result.ok)) {
      return { results, retryAfterMs: AUTO_BACKUP_FAILURE_RETRY_MS };
    }
    if (token !== null) {
      await db.run('DELETE FROM app_settings WHERE key = ? AND value = ?', [
        AUTO_BACKUP_PENDING_KEY,
        token,
      ]);
    }
    return {
      results,
      retryAfterMs: (await hasAutoBackupPending(db)) ? AUTO_BACKUP_COOLDOWN_MS : null,
    };
  } catch (err) {
    logWarn('cloud-backup', 'auto_backup_aborted', '自动云备份未能启动', {
      error: err instanceof Error ? err.message : String(err),
    });
    return { results: [], retryAfterMs: AUTO_BACKUP_FAILURE_RETRY_MS };
  } finally {
    autoBackupInFlight = false;
  }
}
