import type { SqlExecutor } from '../../../db/types';
import {
  logDebug,
  logDiagnostic,
  logWarn,
  traceWriteOperation,
} from '../../../shared/diagnostics/logger';
import type { ThemePreference } from '../../../theme/theme-context';
import { assertBackupSize } from '../../export/limits';
import { generateLedgerExport, importFullLedgerBackup, readLedgerBackup } from '../../export/service';
import type { ValidatedLedgerImport } from '../../export/types';
import { getCloudBackupConfig, saveCloudBackupConfig } from '../config-repository';
import {
  deleteGoogleDriveSnapshot,
  downloadGoogleDriveSnapshot,
  listGoogleDriveSnapshots,
  uploadGoogleDriveSnapshot,
} from '../google-drive-provider';
import { AUTO_CLOUD_SNAPSHOT_FILENAME, buildCloudSnapshotFilename } from '../rules';
import type {
  CloudBackupDeps,
  CloudBackupEndpoint,
  CloudBackupRunResult,
  CloudCredentialStore,
  CloudProviderId,
  CloudSnapshotItem,
} from '../types';
import {
  deleteWebDavSnapshot,
  downloadWebDavSnapshot,
  listWebDavSnapshots,
  uploadWebDavSnapshot,
} from '../webdav-provider';
import { getAutoBackupGeneration } from './pending-state';
import { getCloudBackupOverview } from './endpoints';
import {
  findEndpointOrThrow,
  getStoredWebDavParams,
  persistGoogleFolderIdIfChanged,
  resolveCredentials,
  resolveGoogleSession,
} from './shared';

export type CloudBackupMode = 'manual' | 'auto';

function endpointStateSnapshot(endpoint: CloudBackupEndpoint): Record<string, unknown> {
  return {
    endpointId: endpoint.id,
    provider: endpoint.provider,
    lastBackupAt: endpoint.lastBackupAt,
    lastStatus: endpoint.lastStatus,
    lastError: endpoint.lastError,
  };
}

interface EndpointUploadOutcome {
  endpointId: string;
  result: CloudBackupRunResult;
  syncedAt?: string;
  updatedFolderId?: string;
  beforeState: Record<string, unknown>;
  steps: Record<string, unknown>[];
  durationMs: number;
}

async function uploadArtifactToEndpoint(
  endpoint: CloudBackupEndpoint,
  artifact: { content: string; transactionCount: number },
  filename: string,
  mode: CloudBackupMode,
  now: Date,
  credentials: CloudCredentialStore,
  deps?: CloudBackupDeps
): Promise<EndpointUploadOutcome> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const startedAt = Date.now();
  const beforeState = endpointStateSnapshot(endpoint);
  const steps: Record<string, unknown>[] = [];
  const step = (name: string, detail?: Record<string, unknown>): void => {
    steps.push({ step: name, ok: true, ...(detail ?? {}) });
  };

  try {
    assertBackupSize(artifact.content, '云端备份文件');
    let updatedFolderId: string | undefined;

    if (endpoint.provider === 'webdav') {
      const params = await getStoredWebDavParams(endpoint, credentials);
      await uploadWebDavSnapshot(params, filename, artifact.content, fetchFn);
      step('上传快照', { filename });
    } else {
      const session = await resolveGoogleSession(endpoint, credentials, deps);
      if (session.folderIdChanged) {
        updatedFolderId = session.folderId;
      }
      await uploadGoogleDriveSnapshot({
        accessToken: session.accessToken,
        folderId: session.folderId,
        filename,
        content: artifact.content,
        fetchFn,
        replaceExisting: mode === 'auto',
      });
      step('上传快照', { filename });
    }

    const syncedAt = now.toISOString();
    return {
      endpointId: endpoint.id,
      result: {
        endpointId: endpoint.id,
        endpointName: endpoint.name,
        provider: endpoint.provider,
        ok: true,
        filename,
        transactionCount: artifact.transactionCount,
      },
      syncedAt,
      updatedFolderId,
      beforeState,
      steps,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : '云备份失败';
    steps.push({ step: '备份失败', ok: false, error: message });
    return {
      endpointId: endpoint.id,
      result: {
        endpointId: endpoint.id,
        endpointName: endpoint.name,
        provider: endpoint.provider,
        ok: false,
        error: message,
      },
      beforeState,
      steps,
      durationMs: Date.now() - startedAt,
    };
  }
}

async function commitEndpointOutcomes(
  db: SqlExecutor,
  outcomes: readonly EndpointUploadOutcome[],
  mode: CloudBackupMode,
  exportStep: Record<string, unknown>[]
): Promise<void> {
  if (outcomes.length === 0) {
    return;
  }
  const byId = new Map(outcomes.map((o) => [o.endpointId, o]));
  const latest = await getCloudBackupConfig(db);
  const nowIso = outcomes.find((o) => o.syncedAt)?.syncedAt;

  const updatedEndpoints = latest.endpoints.map((ep) => {
    const outcome = byId.get(ep.id);
    if (!outcome) {
      return ep;
    }
    if (outcome.result.ok) {
      const patchedBase = {
        ...ep,
        lastBackupAt: outcome.syncedAt ?? ep.lastBackupAt,
        lastStatus: 'success' as const,
        lastError: null,
      };
      if (patchedBase.provider === 'google-drive' && outcome.updatedFolderId) {
        return { ...patchedBase, folderId: outcome.updatedFolderId };
      }
      return patchedBase;
    }
    return {
      ...ep,
      lastStatus: 'error' as const,
      lastError: outcome.result.error ?? '云备份失败',
    };
  });

  await saveCloudBackupConfig(db, { endpoints: updatedEndpoints }, nowIso, { silent: true });

  const afterById = new Map(updatedEndpoints.map((ep) => [ep.id, ep]));
  for (const outcome of outcomes) {
    const afterEp = afterById.get(outcome.endpointId);
    const fullSteps = [
      ...exportStep,
      ...outcome.steps,
      ...(outcome.result.ok ? [{ step: '落库备份状态', ok: true, syncedAt: outcome.syncedAt }] : []),
    ];
    if (outcome.result.ok) {
      logDiagnostic('info', 'cloud-backup', `backup_${mode}_success`, '云备份完成', {
        endpointId: outcome.endpointId,
        provider: outcome.result.provider,
        filename: outcome.result.filename,
        transactionCount: outcome.result.transactionCount,
        before: outcome.beforeState,
        after: afterEp ? endpointStateSnapshot(afterEp) : null,
        steps: fullSteps,
        durationMs: outcome.durationMs,
      });
    } else {
      logWarn('cloud-backup', 'backup_failed', '云备份失败', {
        endpointId: outcome.endpointId,
        provider: outcome.result.provider,
        mode,
        error: outcome.result.error,
        before: outcome.beforeState,
        after: afterEp ? endpointStateSnapshot(afterEp) : null,
        steps: fullSteps,
        durationMs: outcome.durationMs,
      });
    }
  }
}

/**
 * 向指定单个备份点执行一次完整账本快照备份。
 */
export async function backupToCloudEndpoint(
  db: SqlExecutor,
  endpointId: string,
  deps?: CloudBackupDeps,
  mode: CloudBackupMode = 'manual'
): Promise<CloudBackupRunResult> {
  const now = (deps?.now ?? (() => new Date()))();
  const credentials = await resolveCredentials(deps);
  const config = await getCloudBackupConfig(db);
  const endpoint = findEndpointOrThrow(config, endpointId);

  const exportSteps: Record<string, unknown>[] = [];
  const artifact = await generateLedgerExport(db, now, {
    mergeInto: (name, detail) => {
      exportSteps.push({ step: name, ok: true, ...(detail ?? {}) });
    },
  });
  const filename =
    mode === 'auto' ? AUTO_CLOUD_SNAPSHOT_FILENAME : buildCloudSnapshotFilename(now);

  const outcome = await uploadArtifactToEndpoint(
    endpoint,
    artifact,
    filename,
    mode,
    now,
    credentials,
    deps
  );
  await commitEndpointOutcomes(db, [outcome], mode, exportSteps);
  return outcome.result;
}

/**
 * 向全部已启用且凭据就绪的备份点同步上传同一份完整账本快照。
 */
export async function backupToAllEnabledEndpoints(
  db: SqlExecutor,
  deps?: CloudBackupDeps,
  mode: CloudBackupMode = 'manual',
  options?: { generation?: number }
): Promise<CloudBackupRunResult[]> {
  const overview = await getCloudBackupOverview(db, deps);
  if (overview.readyEndpoints.length === 0) {
    throw new Error('请先添加并启用至少一个云备份点');
  }

  const now = (deps?.now ?? (() => new Date()))();
  const credentials = await resolveCredentials(deps);
  const exportSteps: Record<string, unknown>[] = [];
  const artifact = await generateLedgerExport(db, now, {
    mergeInto: (name, detail) => {
      exportSteps.push({ step: name, ok: true, ...(detail ?? {}) });
    },
  });
  if (
    options?.generation !== undefined &&
    options.generation !== getAutoBackupGeneration()
  ) {
    return [];
  }
  const filename =
    mode === 'auto' ? AUTO_CLOUD_SNAPSHOT_FILENAME : buildCloudSnapshotFilename(now);

  const outcomes = await Promise.all(
    overview.readyEndpoints.map((endpoint) =>
      uploadArtifactToEndpoint(endpoint, artifact, filename, mode, now, credentials, deps)
    )
  );
  await commitEndpointOutcomes(db, outcomes, mode, exportSteps);
  return outcomes.map((o) => o.result);
}

/**
 * 列出指定备份点的全部云端备份文件（含自动滚动文件与手动快照，按时间倒序）。
 */
export async function listCloudSnapshots(
  db: SqlExecutor,
  endpointId: string,
  deps?: CloudBackupDeps
): Promise<CloudSnapshotItem[]> {
  const startedAt = Date.now();
  let provider: CloudProviderId | null = null;
  try {
    const fetchFn = deps?.fetchFn ?? fetch;
    const credentials = await resolveCredentials(deps);
    const config = await getCloudBackupConfig(db);
    const endpoint = findEndpointOrThrow(config, endpointId);
    provider = endpoint.provider;

    let snapshots: CloudSnapshotItem[];
    if (endpoint.provider === 'webdav') {
      const params = await getStoredWebDavParams(endpoint, credentials);
      snapshots = await listWebDavSnapshots(params, fetchFn);
    } else {
      const session = await resolveGoogleSession(endpoint, credentials, deps);
      if (session.folderIdChanged) {
        await persistGoogleFolderIdIfChanged(db, endpoint.id, session.folderId);
      }
      snapshots = await listGoogleDriveSnapshots(session.accessToken, session.folderId, fetchFn);
    }
    logDebug('cloud-backup', 'snapshots_listed', '读取云端快照列表', {
      endpointId,
      provider,
      count: snapshots.length,
      durationMs: Date.now() - startedAt,
    });
    return snapshots;
  } catch (err) {
    logWarn('cloud-backup', 'snapshots_list_failed', '读取云端快照列表失败', {
      endpointId,
      provider,
      error: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - startedAt,
    });
    throw err;
  }
}

/**
 * 从指定备份点下载云端快照并执行完整结构、外键与完整性指纹校验（不修改本地数据库）。
 */
export async function downloadAndValidateCloudSnapshot(
  db: SqlExecutor,
  endpointId: string,
  snapshot: CloudSnapshotItem,
  deps?: CloudBackupDeps,
  password?: string
): Promise<ValidatedLedgerImport> {
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'snapshot_downloaded',
    message: '下载并校验云端快照',
    context: () => ({ input: { endpointId, provider: snapshot.provider, filename: snapshot.filename } }),
    run: async (step) => {
      const fetchFn = deps?.fetchFn ?? fetch;
      const credentials = await resolveCredentials(deps);
      const config = await getCloudBackupConfig(db);
      const endpoint = findEndpointOrThrow(config, endpointId);

      let rawText: string;
      if (endpoint.provider === 'webdav') {
        const params = await getStoredWebDavParams(endpoint, credentials);
        rawText = await downloadWebDavSnapshot(params, snapshot.filename, fetchFn);
      } else {
        const session = await resolveGoogleSession(endpoint, credentials, deps);
        if (session.folderIdChanged) {
          await persistGoogleFolderIdIfChanged(db, endpoint.id, session.folderId);
        }
        rawText = await downloadGoogleDriveSnapshot(session.accessToken, snapshot.id, fetchFn);
      }
      step('下载快照正文', { bytes: rawText.length });

      const validated = await readLedgerBackup(db, rawText, password);
      step('校验备份结构、加密状态与指纹', { checksumMatched: validated.checksumMatched });
      return validated;
    },
  });
}

/**
 * 使用已通过校验的云端快照原子覆盖恢复本地账本；调用方在事务前抑制自动备份并在成功后清除待备份令牌。
 */
export async function restoreCloudSnapshot(
  db: SqlExecutor,
  validated: ValidatedLedgerImport,
  source?: { provider: CloudProviderId; filename?: string }
): Promise<{
  themePreference: ThemePreference;
  accountCount: number;
  categoryCount: number;
  quickTemplateCount: number;
  transactionCount: number;
}> {
  return importFullLedgerBackup(db, validated.payload, {
    source: source
      ? { channel: source.provider, filename: source.filename }
      : { channel: 'local' },
  });
}

/**
 * 删除指定备份点云端单份手动快照。
 */
export async function deleteCloudSnapshot(
  db: SqlExecutor,
  endpointId: string,
  snapshot: CloudSnapshotItem,
  deps?: CloudBackupDeps
): Promise<void> {
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'snapshot_deleted',
    message: '删除云端快照',
    level: 'warn',
    context: () => ({ input: { endpointId, provider: snapshot.provider, filename: snapshot.filename } }),
    run: async (step) => {
      const fetchFn = deps?.fetchFn ?? fetch;
      const credentials = await resolveCredentials(deps);
      const config = await getCloudBackupConfig(db);
      const endpoint = findEndpointOrThrow(config, endpointId);

      if (endpoint.provider === 'webdav') {
        const params = await getStoredWebDavParams(endpoint, credentials);
        await deleteWebDavSnapshot(params, snapshot.filename, fetchFn);
        step('删除 WebDAV 快照', { filename: snapshot.filename });
        return;
      }

      const session = await resolveGoogleSession(endpoint, credentials, deps);
      if (session.folderIdChanged) {
        await persistGoogleFolderIdIfChanged(db, endpoint.id, session.folderId);
      }
      await deleteGoogleDriveSnapshot(session.accessToken, snapshot.id, fetchFn);
      step('删除 Google Drive 快照', { filename: snapshot.filename });
    },
  });
}
