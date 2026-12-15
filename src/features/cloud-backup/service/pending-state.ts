import type { SqlExecutor } from '../../../db/types';
import { createId } from '../../../shared/id/id';
import { getAppSetting, setAppSetting } from '../../settings/repository';

/** 自动云备份抑制截止时间戳（导入恢复或清空账本后短期跳过自动回传） */
let autoBackupSuppressedUntilMs = 0;

/**
 * 自动备份代际：每当真实变更提交、恢复抑制或清除待备份令牌时递增。
 * 旧定时任务只携带旧代际执行，恢复/清空后自动失效，避免把恢复后的数据或空账本回传覆盖云端。
 */
let autoBackupGeneration = 0;

export function getAutoBackupGeneration(): number {
  return autoBackupGeneration;
}

export const AUTO_BACKUP_PENDING_KEY = 'cloud_backup_pending_v1';

export function isAutoBackupSuppressed(nowMs: number): boolean {
  return nowMs < autoBackupSuppressedUntilMs;
}

export function resetAutoBackupSuppressionForTests(): void {
  autoBackupSuppressedUntilMs = 0;
}

/**
 * 在导入恢复或重置账本后临时抑制自动云备份，避免刚恢复的数据立即回传覆盖历史滚动窗口。
 */
export function suppressAutoCloudBackup(durationMs: number = 20_000): void {
  autoBackupGeneration += 1;
  const until = Date.now() + Math.max(0, durationMs);
  if (until > autoBackupSuppressedUntilMs) {
    autoBackupSuppressedUntilMs = until;
  }
}

/** 标记「有变更待自动备份」：持久化令牌，App 被杀后下次启动可补传 */
export async function markAutoBackupPending(db: SqlExecutor): Promise<void> {
  if (Date.now() < autoBackupSuppressedUntilMs) {
    return;
  }
  autoBackupGeneration += 1;
  await setAppSetting(db, AUTO_BACKUP_PENDING_KEY, createId('pending'), undefined, {
    silent: true,
  });
}

/** 清除待自动备份令牌并递增代际，使已排队的旧定时任务失效。 */
export async function clearAutoBackupPending(db: SqlExecutor): Promise<void> {
  autoBackupGeneration += 1;
  await db.run('DELETE FROM app_settings WHERE key = ?', [AUTO_BACKUP_PENDING_KEY]);
}

export async function hasAutoBackupPending(db: SqlExecutor): Promise<boolean> {
  return (await getAppSetting(db, AUTO_BACKUP_PENDING_KEY)) !== null;
}
