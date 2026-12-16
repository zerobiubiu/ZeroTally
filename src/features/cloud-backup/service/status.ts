import type { SqlExecutor } from '../../../db/types';
import { getCloudBackupConfig } from '../config-repository';
import type { CloudSyncStatus } from '../types';
import { hasAutoBackupPending } from './pending-state';

export interface CloudBackupStatusSummary {
  /** 是否存在启用中的备份点（不解析硬件凭据，只看配置） */
  configured: boolean;
  /** 是否有待自动同步的账本变更 */
  pending: boolean;
  lastBackupAt: string | null;
  lastStatus: CloudSyncStatus | null;
  lastError: string | null;
}

/** 只读云备份状态摘要：供设置抽屉显示「已同步 / 待同步 / 同步失败 / 未配置」 */
export async function getCloudBackupStatusSummary(
  db: SqlExecutor
): Promise<CloudBackupStatusSummary> {
  const [config, pending] = await Promise.all([
    getCloudBackupConfig(db),
    hasAutoBackupPending(db),
  ]);
  const enabled = config.endpoints.filter((endpoint) => endpoint.enabled);
  const latest = enabled
    .filter((endpoint) => endpoint.lastBackupAt !== null)
    .sort((a, b) => (b.lastBackupAt ?? '').localeCompare(a.lastBackupAt ?? ''))[0];
  const failed = enabled.find((endpoint) => endpoint.lastStatus === 'error');
  return {
    configured: enabled.length > 0,
    pending,
    lastBackupAt: latest?.lastBackupAt ?? null,
    lastStatus: failed ? 'error' : (latest?.lastStatus ?? null),
    lastError: failed?.lastError ?? null,
  };
}
