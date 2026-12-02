import type { SqlExecutor } from '../../db/types';
import {
  logDebug,
  logDiagnostic,
  logWarn,
  traceWriteOperation,
} from '../../shared/diagnostics/logger';
import { createId } from '../../shared/id/id';
import type { ThemePreference } from '../../theme/theme-context';
import {
  generateLedgerExport,
  importFullLedgerBackup,
  parseAndValidateFullBackup,
} from '../export/service';
import type { ValidatedLedgerImport } from '../export/types';
import { getAppSetting, setAppSetting } from '../settings/repository';
import { getCloudBackupConfig, saveCloudBackupConfig } from './config-repository';
import {
  authorizeGoogleDriveAccount,
  deleteGoogleDriveSnapshot,
  downloadGoogleDriveSnapshot,
  ensureGoogleDriveFolder,
  ensureValidGoogleAccessToken,
  listGoogleDriveSnapshots,
  revokeGoogleDriveToken,
  uploadGoogleDriveSnapshot,
} from './google-drive-provider';
import {
  AUTO_CLOUD_SNAPSHOT_FILENAME,
  buildCloudSnapshotFilename,
  GOOGLE_DRIVE_FOLDER_NAME,
  inferWebDavEndpointName,
  normalizeCloudEndpointName,
  normalizeGoogleClientId,
  normalizeGoogleDriveFolderName,
  normalizeWebDavDirectory,
  normalizeWebDavServerUrl,
} from './rules';
import type {
  CloudBackupConfig,
  CloudBackupDeps,
  CloudBackupEndpoint,
  CloudBackupEndpointOverview,
  CloudBackupOverview,
  CloudBackupRunResult,
  CloudCredentialStore,
  CloudProviderId,
  CloudSnapshotItem,
  ConnectGoogleDriveEndpointInput,
  GoogleDriveEndpoint,
  GoogleOAuthRuntime,
  SaveWebDavEndpointInput,
  WebDavEndpoint,
} from './types';
import {
  deleteWebDavSnapshot,
  downloadWebDavSnapshot,
  listWebDavSnapshots,
  testWebDavConnection,
  uploadWebDavSnapshot,
  type WebDavConnectionParams,
} from './webdav-provider';

/** 自动云备份抑制截止时间戳（导入恢复或清空账本后短期跳过自动回传） */
let autoBackupSuppressedUntilMs = 0;
/** 自动云备份并发防重入锁 */
let autoBackupInFlight = false;
/** 上次自动云备份触发时间戳（用于冷却保护） */
let lastAutoBackupCompletedAtMs = 0;

const AUTO_BACKUP_COOLDOWN_MS = 60_000;
const AUTO_BACKUP_PENDING_KEY = 'cloud_backup_pending_v1';

/**
 * 在导入恢复或重置账本后临时抑制自动云备份，避免刚恢复的数据立即回传覆盖历史滚动窗口。
 */
export function suppressAutoCloudBackup(durationMs: number = 20_000): void {
  const until = Date.now() + Math.max(0, durationMs);
  if (until > autoBackupSuppressedUntilMs) {
    autoBackupSuppressedUntilMs = until;
  }
}

/**
 * 仅供单元测试重置自动备份内存状态。
 */
export function __resetAutoBackupStateForTests(): void {
  autoBackupSuppressedUntilMs = 0;
  autoBackupInFlight = false;
  lastAutoBackupCompletedAtMs = 0;
}

async function resolveCredentials(deps?: CloudBackupDeps): Promise<CloudCredentialStore> {
  if (deps?.credentials) {
    return deps.credentials;
  }
  const mod = await import('./native-runtime');
  return mod.expoSecureCredentialStore;
}

async function resolveGoogleOAuthRuntime(deps?: CloudBackupDeps): Promise<GoogleOAuthRuntime> {
  if (deps?.googleOAuthRuntime) {
    return deps.googleOAuthRuntime;
  }
  const mod = await import('./native-runtime');
  return mod.expoGoogleOAuthRuntime;
}

function resolvePresetGoogleClientId(deps?: CloudBackupDeps): string {
  if (deps?.presetGoogleClientId !== undefined) {
    return deps.presetGoogleClientId.trim();
  }
  const raw = process.env.EXPO_PUBLIC_GOOGLE_DRIVE_ANDROID_CLIENT_ID;
  return typeof raw === 'string' ? raw.trim() : '';
}

function getEffectiveGoogleClientId(
  endpoint: Pick<GoogleDriveEndpoint, 'clientId'>,
  presetClientId: string
): string {
  const custom = endpoint.clientId.trim();
  return custom || presetClientId;
}

function findEndpointOrThrow(
  config: CloudBackupConfig,
  endpointId: string
): CloudBackupEndpoint {
  const endpoint = config.endpoints.find((item) => item.id === endpointId);
  if (!endpoint) {
    throw new Error('未找到对应的云备份点，可能已被删除');
  }
  return endpoint;
}

/**
 * 读取全部云备份点总览状态（含非敏感配置、各备份点硬件凭据就绪标记与已启用就绪备份点列表）。
 */
export async function getCloudBackupOverview(
  db: SqlExecutor,
  deps?: CloudBackupDeps
): Promise<CloudBackupOverview> {
  const credentials = await resolveCredentials(deps);
  const presetGoogleClientId = resolvePresetGoogleClientId(deps);
  const config = await getCloudBackupConfig(db);

  const endpoints: CloudBackupEndpointOverview[] = await Promise.all(
    config.endpoints.map(async (endpoint) => {
      if (endpoint.provider === 'webdav') {
        const pwd = await credentials.getWebDavPassword(endpoint.id);
        const hasCredentials = typeof pwd === 'string' && pwd.length > 0;
        const isConfigured =
          endpoint.serverUrl.trim().length > 0 &&
          endpoint.username.trim().length > 0 &&
          hasCredentials;
        return {
          endpoint,
          hasCredentials,
          isConfigured,
          isReady: endpoint.enabled && isConfigured,
        };
      }
      const tokens = await credentials.getGoogleDriveTokens(endpoint.id);
      const hasCredentials = tokens !== null;
      const isConfigured =
        hasCredentials && getEffectiveGoogleClientId(endpoint, presetGoogleClientId).length > 0;
      return {
        endpoint,
        hasCredentials,
        isConfigured,
        isReady: endpoint.enabled && isConfigured,
      };
    })
  );

  return {
    config,
    endpoints,
    presetGoogleClientId,
    readyEndpoints: endpoints.filter((item) => item.isReady).map((item) => item.endpoint),
  };
}

async function resolveWebDavParamsFromInput(
  input: SaveWebDavEndpointInput,
  credentials: CloudCredentialStore
): Promise<WebDavConnectionParams> {
  const serverUrl = normalizeWebDavServerUrl(input.serverUrl, input.allowInsecureHttp);
  const remoteDirectory = normalizeWebDavDirectory(input.remoteDirectory);
  const username = input.username.trim();
  if (!username) {
    throw new Error('请输入 WebDAV 账号');
  }

  let password = input.password ?? '';
  if (!password && input.id) {
    password = (await credentials.getWebDavPassword(input.id)) ?? '';
  }
  if (!password) {
    throw new Error('请输入 WebDAV 密码或应用专用密码');
  }

  return {
    serverUrl,
    username,
    password,
    remoteDirectory,
    allowInsecureHttp: input.allowInsecureHttp,
  };
}

/**
 * 测试 WebDAV 备份点连接（编辑已有备份点留空密码时自动复用其加密保存的原密码）。
 */
export async function testWebDavEndpoint(
  input: SaveWebDavEndpointInput,
  deps?: CloudBackupDeps
): Promise<void> {
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'webdav_tested',
    message: '测试 WebDAV 备份点连接',
    context: () => ({
      input: {
        endpointId: input.id ?? null,
        allowInsecureHttp: input.allowInsecureHttp,
        remoteDirectory: input.remoteDirectory,
      },
    }),
    run: async (step) => {
      const credentials = await resolveCredentials(deps);
      const params = await resolveWebDavParamsFromInput(input, credentials);
      step('校验 WebDAV 参数', { remoteDirectory: params.remoteDirectory });
      await testWebDavConnection(params, deps?.fetchFn ?? fetch);
      step('测试远端连接');
    },
  });
}

/**
 * 新增或编辑一个 WebDAV 备份点：非敏感参数写入 SQLite app_settings，密码独立存入 SecureStore。
 */
export async function saveWebDavEndpoint(
  db: SqlExecutor,
  input: SaveWebDavEndpointInput,
  deps?: CloudBackupDeps
): Promise<{ config: CloudBackupConfig; endpoint: WebDavEndpoint }> {
  let targetId = input.id ?? '';
  return traceWriteOperation({
    module: 'cloud-backup',
    event: input.id ? 'webdav_updated' : 'webdav_added',
    message: input.id ? '更新 WebDAV 备份点' : '新增 WebDAV 备份点',
    context: () => ({
      input: {
        endpointId: targetId || null,
        enabled: input.enabled ?? true,
        passwordChanged: Boolean(input.password),
      },
    }),
    run: async (step) => {
      const credentials = await resolveCredentials(deps);
      const params = await resolveWebDavParamsFromInput(input, credentials);
      const current = await getCloudBackupConfig(db);

      const existing = input.id
        ? current.endpoints.find(
            (item): item is WebDavEndpoint => item.id === input.id && item.provider === 'webdav'
          )
        : undefined;
      const endpointId = existing?.id ?? createId('ep');
      targetId = endpointId;

      if (input.password && input.password.length > 0) {
        await credentials.setWebDavPassword(endpointId, input.password);
        step('保存加密密码');
      }

      const endpoint: WebDavEndpoint = {
        id: endpointId,
        provider: 'webdav',
        name: normalizeCloudEndpointName(input.name, inferWebDavEndpointName(params.serverUrl)),
        enabled: input.enabled ?? existing?.enabled ?? true,
        serverUrl: params.serverUrl,
        username: params.username,
        remoteDirectory: params.remoteDirectory,
        allowInsecureHttp: params.allowInsecureHttp,
        lastBackupAt: existing?.lastBackupAt ?? null,
        lastStatus: existing?.lastStatus === 'error' ? 'idle' : (existing?.lastStatus ?? 'idle'),
        lastError: null,
      };

      const nextEndpoints = existing
        ? current.endpoints.map((item) => (item.id === endpointId ? endpoint : item))
        : [...current.endpoints, endpoint];

      const next: CloudBackupConfig = { endpoints: nextEndpoints };
      await saveCloudBackupConfig(db, next, undefined, { mergeInto: step });
      return { config: next, endpoint };
    },
  });
}

/**
 * 新增或重新授权一个 Google Drive 备份点（OAuth 2.0 PKCE），按备份点 ID 独立保存加密令牌。
 */
export async function connectGoogleDriveEndpoint(
  db: SqlExecutor,
  input: ConnectGoogleDriveEndpointInput,
  deps?: CloudBackupDeps
): Promise<{ config: CloudBackupConfig; endpoint: GoogleDriveEndpoint }> {
  let targetId = input.id ?? '';
  let beforeEnabled: boolean | null = null;
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'google_drive_connected',
    message: input.id ? '更新 Google Drive 备份点授权' : '新增 Google Drive 备份点',
    context: () => ({
      before: { endpointId: targetId || null, enabled: beforeEnabled },
      after: { endpointId: targetId || null, enabled: true },
    }),
    run: async (step) => {
      const presetClientId = resolvePresetGoogleClientId(deps);
      const [credentials, runtime, current] = await Promise.all([
        resolveCredentials(deps),
        resolveGoogleOAuthRuntime(deps),
        getCloudBackupConfig(db),
      ]);

      const existing = input.id
        ? current.endpoints.find(
            (item): item is GoogleDriveEndpoint =>
              item.id === input.id && item.provider === 'google-drive'
          )
        : undefined;
      beforeEnabled = existing?.enabled ?? null;

      const folderName = normalizeGoogleDriveFolderName(
        input.folderName ?? existing?.folderName ?? GOOGLE_DRIVE_FOLDER_NAME
      );

      const rawClientId =
        input.clientId !== undefined && input.clientId.trim().length > 0
          ? input.clientId.trim()
          : existing
            ? getEffectiveGoogleClientId(existing, presetClientId)
            : presetClientId;
      const normalizedClientId = normalizeGoogleClientId(rawClientId);

      const authResult = await authorizeGoogleDriveAccount({
        clientId: normalizedClientId,
        runtime,
        fetchFn: deps?.fetchFn ?? fetch,
        now: deps?.now,
      });
      step('完成 OAuth PKCE 授权');

      const endpointId = existing?.id ?? createId('ep');
      targetId = endpointId;

      await credentials.setGoogleDriveTokens(endpointId, authResult.tokens);
      step('保存加密 OAuth 令牌');

      const isDifferentAccount =
        existing !== undefined &&
        existing.accountEmail !== null &&
        authResult.accountEmail !== null &&
        existing.accountEmail !== authResult.accountEmail;
      const isDifferentFolder = existing !== undefined && existing.folderName !== folderName;

      const endpoint: GoogleDriveEndpoint = {
        id: endpointId,
        provider: 'google-drive',
        name: normalizeCloudEndpointName(
          input.name,
          existing?.name || authResult.accountEmail || 'Google Drive'
        ),
        enabled: true,
        clientId:
          input.clientId !== undefined ? input.clientId.trim() : (existing?.clientId ?? ''),
        accountEmail: authResult.accountEmail,
        accountName: authResult.accountName,
        folderName,
        folderId:
          isDifferentAccount || isDifferentFolder ? null : (existing?.folderId ?? null),
        lastBackupAt: existing?.lastBackupAt ?? null,
        lastStatus: existing?.lastStatus === 'error' ? 'idle' : (existing?.lastStatus ?? 'idle'),
        lastError: null,
      };

      const nextEndpoints = existing
        ? current.endpoints.map((item) => (item.id === endpointId ? endpoint : item))
        : [...current.endpoints, endpoint];

      const next: CloudBackupConfig = { endpoints: nextEndpoints };
      await saveCloudBackupConfig(db, next, undefined, { mergeInto: step });
      return { config: next, endpoint };
    },
  });
}

/**
 * 启停指定备份点（仅控制是否参与同步备份，保留已存配置与加密凭据）。
 */
export async function setCloudEndpointEnabled(
  db: SqlExecutor,
  endpointId: string,
  enabled: boolean
): Promise<CloudBackupConfig> {
  let beforeEnabled: boolean | null = null;
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'endpoint_toggled',
    message: enabled ? '启用云备份点' : '暂停云备份点',
    context: () => ({
      endpointId,
      before: { enabled: beforeEnabled },
      after: { enabled },
    }),
    run: async (step) => {
      const current = await getCloudBackupConfig(db);
      const target = findEndpointOrThrow(current, endpointId);
      beforeEnabled = target.enabled;
      const next: CloudBackupConfig = {
        endpoints: current.endpoints.map((item) =>
          item.id === endpointId ? { ...item, enabled } : item
        ),
      };
      await saveCloudBackupConfig(db, next, undefined, { mergeInto: step });
      return next;
    },
  });
}

/**
 * 删除指定备份点并彻底清除其硬件安全存储中的凭据/令牌（Google Drive 会尽力吊销远端令牌；远端已上传快照不受影响）。
 */
export async function removeCloudEndpoint(
  db: SqlExecutor,
  endpointId: string,
  deps?: CloudBackupDeps
): Promise<CloudBackupConfig> {
  let removedProvider: CloudProviderId | null = null;
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'endpoint_removed',
    message: '删除云备份点',
    level: 'warn',
    context: () => ({
      endpointId,
      provider: removedProvider,
    }),
    run: async (step) => {
      const credentials = await resolveCredentials(deps);
      const current = await getCloudBackupConfig(db);
      const target = findEndpointOrThrow(current, endpointId);
      removedProvider = target.provider;

      if (target.provider === 'webdav') {
        await credentials.deleteWebDavPassword(endpointId);
        step('清除 WebDAV 本地加密密码');
      } else {
        const existingTokens = await credentials.getGoogleDriveTokens(endpointId);
        if (existingTokens) {
          await revokeGoogleDriveToken(
            existingTokens.refreshToken || existingTokens.accessToken,
            deps?.fetchFn ?? fetch
          );
          step('吊销远端令牌');
        }
        await credentials.deleteGoogleDriveTokens(endpointId);
        step('清除本地加密令牌');
      }

      const next: CloudBackupConfig = {
        endpoints: current.endpoints.filter((item) => item.id !== endpointId),
      };
      await saveCloudBackupConfig(db, next, undefined, { mergeInto: step });
      return next;
    },
  });
}

async function getStoredWebDavParams(
  endpoint: WebDavEndpoint,
  credentials: CloudCredentialStore
): Promise<WebDavConnectionParams> {
  const password = await credentials.getWebDavPassword(endpoint.id);
  if (!endpoint.serverUrl.trim() || !endpoint.username.trim() || !password) {
    throw new Error('该 WebDAV 备份点尚未完成配置，请先填写服务器与凭据');
  }
  return {
    serverUrl: endpoint.serverUrl,
    username: endpoint.username,
    password,
    remoteDirectory: endpoint.remoteDirectory,
    allowInsecureHttp: endpoint.allowInsecureHttp,
  };
}

async function resolveGoogleSession(
  endpoint: GoogleDriveEndpoint,
  credentials: CloudCredentialStore,
  deps?: CloudBackupDeps
): Promise<{ accessToken: string; folderId: string; folderIdChanged: boolean }> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const presetClientId = resolvePresetGoogleClientId(deps);
  const clientId = getEffectiveGoogleClientId(endpoint, presetClientId);
  const accessToken = await ensureValidGoogleAccessToken({
    endpointId: endpoint.id,
    clientId,
    credentials,
    fetchFn,
    now: deps?.now,
  });
  const folderId = await ensureGoogleDriveFolder(
    accessToken,
    endpoint.folderId,
    fetchFn,
    endpoint.folderName
  );
  return {
    accessToken,
    folderId,
    folderIdChanged: folderId !== endpoint.folderId,
  };
}

async function persistGoogleFolderIdIfChanged(
  db: SqlExecutor,
  endpointId: string,
  folderId: string
): Promise<void> {
  const latest = await getCloudBackupConfig(db);
  const nextEndpoints = latest.endpoints.map((item) =>
    item.id === endpointId && item.provider === 'google-drive'
      ? { ...item, folderId }
      : item
  );
  await saveCloudBackupConfig(db, { endpoints: nextEndpoints }, undefined, { silent: true });
}

export type CloudBackupMode = 'manual' | 'auto';

/** 诊断快照：备份点同步状态（仅 ID、类型、时间与状态，绝不携带 URL/账号/邮箱/凭据） */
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
 * 向指定单个备份点执行一次完整账本快照备份：
 * - 手动模式：生成带 UTC 时间戳的新快照（不自动裁剪，由用户自主管理）；
 * - 自动模式：始终覆盖固定单文件 `ZeroTally-auto.json`。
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
 * 向全部已启用且凭据就绪的备份点同步上传同一份完整账本快照（并发上传，单点异常不阻塞其他备份点）。
 */
export async function backupToAllEnabledEndpoints(
  db: SqlExecutor,
  deps?: CloudBackupDeps,
  mode: CloudBackupMode = 'manual'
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
  deps?: CloudBackupDeps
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

      const validated = parseAndValidateFullBackup(rawText);
      step('校验备份结构与指纹', { checksumMatched: validated.checksumMatched });
      return validated;
    },
  });
}

/**
 * 使用已通过校验的云端快照原子覆盖恢复本地账本，并清理待备份令牌避免立即回传覆盖云端。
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
  await clearAutoBackupPending(db);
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

/** 自动备份运行结果；retryAfterMs 非空表示仍有未备份的变更，调用方须到点重试 */
export interface AutoBackupOutcome {
  results: CloudBackupRunResult[];
  retryAfterMs: number | null;
}

const AUTO_BACKUP_FAILURE_RETRY_MS = 5 * 60_000;
const AUTO_BACKUP_BUSY_RETRY_MS = 5_000;

/** 标记「有变更待自动备份」：持久化令牌，App 被杀后下次启动可补传（属本机运行状态，不进备份） */
export async function markAutoBackupPending(db: SqlExecutor): Promise<void> {
  if (Date.now() < autoBackupSuppressedUntilMs) {
    return;
  }
  await setAppSetting(db, AUTO_BACKUP_PENDING_KEY, createId('pending'), undefined, {
    silent: true,
  });
}

/** 清除待自动备份令牌（用于导入恢复 / 清空账本，或无就绪备份点时防空转） */
export async function clearAutoBackupPending(db: SqlExecutor): Promise<void> {
  await db.run('DELETE FROM app_settings WHERE key = ?', [AUTO_BACKUP_PENDING_KEY]);
}

export async function hasAutoBackupPending(db: SqlExecutor): Promise<boolean> {
  return (await getAppSetting(db, AUTO_BACKUP_PENDING_KEY)) !== null;
}

/**
 * 静默自动云备份入口（默认始终开启，无独立开关）：
 * 由根布局在账本变动防抖后、启动时、退后台与重试到点时调用，
 * 将单文件 `ZeroTally-auto.json` 滚动同步至全部已启用且就绪的备份点；
 * 冷却、并发与单点失败都不丢变更——返回 retryAfterMs 交由调用方重试，全部成功才按值 CAS 清除待备份令牌。
 */
export async function runAutoCloudBackupIfNeeded(
  db: SqlExecutor,
  deps?: CloudBackupDeps & { bypassCooldown?: boolean }
): Promise<AutoBackupOutcome> {
  const nowMs = (deps?.now ? deps.now() : new Date()).getTime();
  if (nowMs < autoBackupSuppressedUntilMs) {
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
    const overview = await getCloudBackupOverview(db, deps);
    if (overview.readyEndpoints.length === 0) {
      await clearAutoBackupPending(db);
      return { results: [], retryAfterMs: null };
    }

    const token = await getAppSetting(db, AUTO_BACKUP_PENDING_KEY);
    const results = await backupToAllEnabledEndpoints(db, deps, 'auto');
    lastAutoBackupCompletedAtMs = (deps?.now ? deps.now() : new Date()).getTime();
    if (results.some((result) => !result.ok)) {
      return { results, retryAfterMs: AUTO_BACKUP_FAILURE_RETRY_MS };
    }
    // 仅当备份期间没有新变更时清除令牌；有新变更则令牌已换，留待下一轮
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
