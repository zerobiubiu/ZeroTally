/**
 * 云备份领域服务统一出口（barrel）：
 * 实现按职责拆分为 service/endpoints.ts、service/sync.ts、service/auto-backup.ts。
 */
export {
  __resetAutoBackupStateForTests,
  clearAutoBackupPending,
  getAutoBackupGeneration,
  hasAutoBackupPending,
  markAutoBackupPending,
  runAutoCloudBackupIfNeeded,
  suppressAutoCloudBackup,
  type AutoBackupOutcome,
} from './service/auto-backup';
export {
  connectGoogleDriveEndpoint,
  getCloudBackupOverview,
  removeCloudEndpoint,
  saveWebDavEndpoint,
  setCloudEndpointEnabled,
  testWebDavEndpoint,
} from './service/endpoints';
export {
  backupToAllEnabledEndpoints,
  backupToCloudEndpoint,
  deleteCloudSnapshot,
  downloadAndValidateCloudSnapshot,
  listCloudSnapshots,
  restoreCloudSnapshot,
  type CloudBackupMode,
} from './service/sync';
export {
  getCloudBackupStatusSummary,
  type CloudBackupStatusSummary,
} from './service/status';
