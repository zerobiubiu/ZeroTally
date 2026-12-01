import type { SqlExecutor } from '../../db/types';
import { logDebug, logDiagnostic, logWarn, traceWriteOperation } from '../../shared/diagnostics/logger';
import { createId } from '../../shared/id/id';
import type { ThemePreference } from '../../theme/theme-context';
import {
  generateLedgerExport,
  importFullLedgerBackup,
  parseAndValidateFullBackup,
} from '../export/service';
import type { ValidatedLedgerImport } from '../export/types';
import { getAppSetting, setAppSetting } from '../settings/repository';
import {
  getCloudBackupConfig,
  saveCloudBackupConfig,
} from './config-repository';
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
  isValidRetentionLimit,
  normalizeGoogleClientId,
  normalizeWebDavDirectory,
  normalizeWebDavServerUrl,
  selectSnapshotsToPrune,
} from './rules';
import type {
  CloudBackupConfig,
  CloudBackupDeps,
  CloudBackupOverview,
  CloudBackupRunResult,
  CloudCredentialStore,
  CloudProviderId,
  CloudRetentionLimit,
  CloudSnapshotItem,
  GoogleOAuthRuntime,
  SaveWebDavInput,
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

function getEffectiveGoogleClientId(config: CloudBackupConfig, presetClientId: string): string {
  const custom = config.googleDrive.clientId.trim();
  return custom || presetClientId;
}

function getReadyProviders(
  config: CloudBackupConfig,
  hasWebDavPassword: boolean,
  hasGoogleDriveTokens: boolean,
  presetClientId: string
): CloudProviderId[] {
  const list: CloudProviderId[] = [];
  if (
    config.webdav.enabled &&
    config.webdav.serverUrl.trim().length > 0 &&
    config.webdav.username.trim().length > 0 &&
    hasWebDavPassword
  ) {
    list.push('webdav');
  }
  if (
    config.googleDrive.enabled &&
    hasGoogleDriveTokens &&
    getEffectiveGoogleClientId(config, presetClientId).length > 0
  ) {
    list.push('google-drive');
  }
  return list;
}

/**
 * 读取云备份总览状态（含非敏感配置、安全凭据就绪标记与已启用通道列表）。
 */
export async function getCloudBackupOverview(
  db: SqlExecutor,
  deps?: CloudBackupDeps
): Promise<CloudBackupOverview> {
  const credentials = await resolveCredentials(deps);
  const presetGoogleClientId = resolvePresetGoogleClientId(deps);
  const [config, webdavPwd, googleTokens] = await Promise.all([
    getCloudBackupConfig(db),
    credentials.getWebDavPassword(),
    credentials.getGoogleDriveTokens(),
  ]);

  const hasWebDavPassword = typeof webdavPwd === 'string' && webdavPwd.length > 0;
  const hasGoogleDriveTokens = googleTokens !== null;

  return {
    config,
    hasWebDavPassword,
    hasGoogleDriveTokens,
    presetGoogleClientId,
    readyProviders: getReadyProviders(
      config,
      hasWebDavPassword,
      hasGoogleDriveTokens,
      presetGoogleClientId
    ),
  };
}

async function resolveWebDavParamsFromInput(
  input: SaveWebDavInput,
  credentials: CloudCredentialStore
): Promise<WebDavConnectionParams> {
  const serverUrl = normalizeWebDavServerUrl(input.serverUrl, input.allowInsecureHttp);
  const remoteDirectory = normalizeWebDavDirectory(input.remoteDirectory);
  const username = input.username.trim();
  if (!username) {
    throw new Error('请输入 WebDAV 账号');
  }

  let password = input.password ?? '';
  if (!password) {
    password = (await credentials.getWebDavPassword()) ?? '';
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
 * 测试 WebDAV 连接（支持在编辑页留空密码时复用已安全保存的原密码）。
 */
export async function testWebDavSettings(
  input: SaveWebDavInput,
  deps?: CloudBackupDeps
): Promise<void> {
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'webdav_tested',
    message: '测试 WebDAV 连接',
    context: () => ({ input: { allowInsecureHttp: input.allowInsecureHttp, remoteDirectory: input.remoteDirectory } }),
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
 * 保存 WebDAV 配置：非敏感参数写入 SQLite app_settings，密码独立存入 SecureStore。
 */
export async function saveWebDavSettings(
  db: SqlExecutor,
  input: SaveWebDavInput,
  deps?: CloudBackupDeps
): Promise<CloudBackupConfig> {
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'webdav_saved',
    message: '保存 WebDAV 配置',
    context: () => ({ input: { enabled: input.enabled ?? true, passwordChanged: Boolean(input.password) } }),
    run: async (step) => {
      const credentials = await resolveCredentials(deps);
      const params = await resolveWebDavParamsFromInput(input, credentials);
      const current = await getCloudBackupConfig(db);

      if (input.password && input.password.length > 0) {
        await credentials.setWebDavPassword(input.password);
      }

      const next: CloudBackupConfig = {
        ...current,
        webdav: {
          ...current.webdav,
          enabled: input.enabled ?? true,
          serverUrl: params.serverUrl,
          username: params.username,
          remoteDirectory: params.remoteDirectory,
          allowInsecureHttp: params.allowInsecureHttp,
          lastError: null,
        },
      };
      await saveCloudBackupConfig(db, next, undefined, { mergeInto: step });
      return next;
    },
  });
}

/**
 * 断开 WebDAV 并彻底清除 SecureStore 中保存的密码。
 */
export async function disconnectWebDav(
  db: SqlExecutor,
  deps?: CloudBackupDeps
): Promise<CloudBackupConfig> {
  let beforeEnabled: boolean | null = null;
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'webdav_disconnected',
    message: '断开 WebDAV',
    level: 'warn',
    context: () => ({
      before: { webdavEnabled: beforeEnabled },
      after: { webdavEnabled: false },
    }),
    run: async (step) => {
      const credentials = await resolveCredentials(deps);
      await credentials.deleteWebDavPassword();
      step('清除 WebDAV 本地加密密码');
      const current = await getCloudBackupConfig(db);
      beforeEnabled = current.webdav.enabled;
      const next: CloudBackupConfig = {
        ...current,
        webdav: {
          ...current.webdav,
          enabled: false,
          lastStatus: 'idle',
          lastError: null,
        },
      };
      await saveCloudBackupConfig(db, next, undefined, { mergeInto: step });
      return next;
    },
  });
}

/**
 * 执行 Google Drive OAuth 2.0 PKCE 登录授权并持久化令牌与账号信息。
 */
export async function connectGoogleDrive(
  db: SqlExecutor,
  input: { clientId?: string },
  deps?: CloudBackupDeps
): Promise<CloudBackupConfig> {
  let beforeEnabled: boolean | null = null;
  let afterEnabled = true;
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'google_drive_connected',
    message: '授权 Google Drive',
    context: () => ({
      before: { googleDriveEnabled: beforeEnabled },
      after: { googleDriveEnabled: afterEnabled },
    }),
    run: async (step) => {
      const presetClientId = resolvePresetGoogleClientId(deps);
      const [credentials, runtime, current] = await Promise.all([
        resolveCredentials(deps),
        resolveGoogleOAuthRuntime(deps),
        getCloudBackupConfig(db),
      ]);
      beforeEnabled = current.googleDrive.enabled;

      const rawClientId =
        input.clientId !== undefined && input.clientId.trim().length > 0
          ? input.clientId.trim()
          : getEffectiveGoogleClientId(current, presetClientId);
      const normalizedClientId = normalizeGoogleClientId(rawClientId);

      const authResult = await authorizeGoogleDriveAccount({
        clientId: normalizedClientId,
        runtime,
        fetchFn: deps?.fetchFn ?? fetch,
        now: deps?.now,
      });
      step('完成 OAuth PKCE 授权');

      await credentials.setGoogleDriveTokens(authResult.tokens);
      step('保存加密 OAuth 令牌');

      // 若切换了不同 Google 账号，清空旧 folderId 缓存避免跨号引用
      const isDifferentAccount =
        current.googleDrive.accountEmail !== null &&
        authResult.accountEmail !== null &&
        current.googleDrive.accountEmail !== authResult.accountEmail;

      const next: CloudBackupConfig = {
        ...current,
        googleDrive: {
          ...current.googleDrive,
          enabled: true,
          clientId: input.clientId !== undefined ? input.clientId.trim() : current.googleDrive.clientId,
          accountEmail: authResult.accountEmail,
          accountName: authResult.accountName,
          folderId: isDifferentAccount ? null : current.googleDrive.folderId,
          lastError: null,
        },
      };
      afterEnabled = next.googleDrive.enabled;
      await saveCloudBackupConfig(db, next, undefined, { mergeInto: step });
      return next;
    },
  });
}

/**
 * 断开 Google Drive：尽力吊销远端令牌、清除 SecureStore 令牌并重置账号连接状态。
 */
export async function disconnectGoogleDrive(
  db: SqlExecutor,
  deps?: CloudBackupDeps
): Promise<CloudBackupConfig> {
  let beforeEnabled: boolean | null = null;
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'google_drive_disconnected',
    message: '断开 Google Drive',
    level: 'warn',
    context: () => ({
      before: { googleDriveEnabled: beforeEnabled },
      after: { googleDriveEnabled: false },
    }),
    run: async (step) => {
      const credentials = await resolveCredentials(deps);
      const existingTokens = await credentials.getGoogleDriveTokens();
      if (existingTokens) {
        await revokeGoogleDriveToken(
          existingTokens.refreshToken || existingTokens.accessToken,
          deps?.fetchFn ?? fetch
        );
        step('吊销远端令牌');
      }
      await credentials.deleteGoogleDriveTokens();
      step('清除本地加密令牌');

      const current = await getCloudBackupConfig(db);
      beforeEnabled = current.googleDrive.enabled;
      const next: CloudBackupConfig = {
        ...current,
        googleDrive: {
          ...current.googleDrive,
          enabled: false,
          accountEmail: null,
          accountName: null,
          folderId: null,
          lastStatus: 'idle',
          lastError: null,
        },
      };
      await saveCloudBackupConfig(db, next, undefined, { mergeInto: step });
      return next;
    },
  });
}

/**
 * 更新云备份全局策略（自动云备份开关、历史快照保留上限、单通道开关）。
 */
export async function updateCloudBackupPolicy(
  db: SqlExecutor,
  patch: {
    autoBackupEnabled?: boolean;
    maxSnapshots?: CloudRetentionLimit;
    webdavEnabled?: boolean;
    googleDriveEnabled?: boolean;
  }
): Promise<CloudBackupConfig> {
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'backup_policy_updated',
    message: '更新云备份策略',
    context: () => ({ input: patch }),
    run: async (step) => {
      const current = await getCloudBackupConfig(db);
      const next: CloudBackupConfig = {
        ...current,
        autoBackupEnabled:
          patch.autoBackupEnabled !== undefined
            ? patch.autoBackupEnabled
            : current.autoBackupEnabled,
        maxSnapshots:
          patch.maxSnapshots !== undefined && isValidRetentionLimit(patch.maxSnapshots)
            ? patch.maxSnapshots
            : current.maxSnapshots,
        webdav: {
          ...current.webdav,
          enabled:
            patch.webdavEnabled !== undefined ? patch.webdavEnabled : current.webdav.enabled,
        },
        googleDrive: {
          ...current.googleDrive,
          enabled:
            patch.googleDriveEnabled !== undefined
              ? patch.googleDriveEnabled
              : current.googleDrive.enabled,
        },
      };
      await saveCloudBackupConfig(db, next, undefined, { mergeInto: step });
      return next;
    },
  });
}

async function getStoredWebDavParams(
  config: CloudBackupConfig,
  credentials: CloudCredentialStore
): Promise<WebDavConnectionParams> {
  const password = await credentials.getWebDavPassword();
  if (!config.webdav.serverUrl.trim() || !config.webdav.username.trim() || !password) {
    throw new Error('WebDAV 尚未完成配置，请先填写服务器与凭据');
  }
  return {
    serverUrl: config.webdav.serverUrl,
    username: config.webdav.username,
    password,
    remoteDirectory: config.webdav.remoteDirectory,
    allowInsecureHttp: config.webdav.allowInsecureHttp,
  };
}

async function resolveGoogleSession(
  db: SqlExecutor,
  config: CloudBackupConfig,
  credentials: CloudCredentialStore,
  deps?: CloudBackupDeps
): Promise<{ accessToken: string; folderId: string }> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const presetClientId = resolvePresetGoogleClientId(deps);
  const clientId = getEffectiveGoogleClientId(config, presetClientId);
  const accessToken = await ensureValidGoogleAccessToken({
    clientId,
    credentials,
    fetchFn,
    now: deps?.now,
  });
  const folderId = await ensureGoogleDriveFolder(
    accessToken,
    config.googleDrive.folderId,
    fetchFn
  );

  if (folderId !== config.googleDrive.folderId) {
    const latest = await getCloudBackupConfig(db);
    await saveCloudBackupConfig(
      db,
      {
        ...latest,
        googleDrive: {
          ...latest.googleDrive,
          folderId,
        },
      },
      undefined,
      { silent: true }
    );
  }

  return { accessToken, folderId };
}

export type CloudBackupMode = 'manual' | 'auto';

/** 诊断快照：云通道备份状态（仅时间与状态，绝不携带服务器地址/用户名/凭据） */
function cloudChannelStateSnapshot(
  config: CloudBackupConfig,
  provider: CloudProviderId
): Record<string, unknown> {
  const channel = provider === 'webdav' ? config.webdav : config.googleDrive;
  return {
    lastBackupAt: channel.lastBackupAt,
    lastStatus: channel.lastStatus,
    lastError: channel.lastError,
  };
}

/**
 * 向指定云通道执行一次完整账本快照备份。
 * - 手动模式：生成带 UTC 时间戳的新快照，并按策略裁剪历史快照；
 * - 自动模式：始终覆盖固定单文件 `ZeroTally-auto.json`，不产生历史快照、不裁剪手动快照。
 */
export async function backupToCloudProvider(
  db: SqlExecutor,
  provider: CloudProviderId,
  deps?: CloudBackupDeps,
  mode: CloudBackupMode = 'manual'
): Promise<CloudBackupRunResult> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const nowFn = deps?.now ?? (() => new Date());
  const now = nowFn();
  const startedAt = Date.now();
  const steps: Record<string, unknown>[] = [];
  const step = (name: string, detail?: Record<string, unknown>): void => {
    steps.push({ step: name, ok: true, ...(detail ?? {}) });
  };
  const credentials = await resolveCredentials(deps);
  const config = await getCloudBackupConfig(db);
  const beforeState = cloudChannelStateSnapshot(config, provider);

  try {
    const artifact = await generateLedgerExport(db, now, { mergeInto: step });
    const filename =
      mode === 'auto' ? AUTO_CLOUD_SNAPSHOT_FILENAME : buildCloudSnapshotFilename(now);
    let prunedCount = 0;

    if (provider === 'webdav') {
      const params = await getStoredWebDavParams(config, credentials);
      await uploadWebDavSnapshot(params, filename, artifact.content, fetchFn);
      step('上传快照', { filename });

      if (mode === 'manual' && config.maxSnapshots > 0) {
        try {
          const allSnapshots = await listWebDavSnapshots(params, fetchFn);
          const toPrune = selectSnapshotsToPrune(allSnapshots, config.maxSnapshots);
          for (const stale of toPrune) {
            await deleteWebDavSnapshot(params, stale.filename, fetchFn);
            prunedCount += 1;
          }
          step('裁剪历史快照', { prunedCount });
        } catch (err) {
          // 历史清理失败不影响本次备份成功，但须留痕
          steps.push({ step: '裁剪历史快照', ok: false, prunedCount, error: String(err) });
        }
      }
    } else {
      const { accessToken, folderId } = await resolveGoogleSession(
        db,
        config,
        credentials,
        deps
      );
      await uploadGoogleDriveSnapshot({
        accessToken,
        folderId,
        filename,
        content: artifact.content,
        fetchFn,
        replaceExisting: mode === 'auto',
      });
      step('上传快照', { filename });

      if (mode === 'manual' && config.maxSnapshots > 0) {
        try {
          const allSnapshots = await listGoogleDriveSnapshots(accessToken, folderId, fetchFn);
          const toPrune = selectSnapshotsToPrune(allSnapshots, config.maxSnapshots);
          for (const stale of toPrune) {
            await deleteGoogleDriveSnapshot(accessToken, stale.id, fetchFn);
            prunedCount += 1;
          }
          step('裁剪历史快照', { prunedCount });
        } catch (err) {
          // 历史清理失败不影响本次备份成功，但须留痕
          steps.push({ step: '裁剪历史快照', ok: false, prunedCount, error: String(err) });
        }
      }
    }

    const latest = await getCloudBackupConfig(db);
    const syncedAt = now.toISOString();
    const updated: CloudBackupConfig =
      provider === 'webdav'
        ? {
            ...latest,
            webdav: {
              ...latest.webdav,
              lastBackupAt: syncedAt,
              lastStatus: 'success',
              lastError: null,
            },
          }
        : {
            ...latest,
            googleDrive: {
              ...latest.googleDrive,
              lastBackupAt: syncedAt,
              lastStatus: 'success',
              lastError: null,
            },
          };
    await saveCloudBackupConfig(db, updated, syncedAt, { silent: true });
    step('落库备份状态', { syncedAt });

    logDiagnostic('info', 'cloud-backup', `backup_${mode}_success`, '云备份完成', {
      provider,
      filename,
      prunedCount,
      transactionCount: artifact.transactionCount,
      before: beforeState,
      after: cloudChannelStateSnapshot(updated, provider),
      steps,
      durationMs: Date.now() - startedAt,
    });

    return {
      provider,
      ok: true,
      filename,
      prunedCount,
      transactionCount: artifact.transactionCount,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : '云备份失败';
    const latest = await getCloudBackupConfig(db);
    const updated: CloudBackupConfig =
      provider === 'webdav'
        ? {
            ...latest,
            webdav: {
              ...latest.webdav,
              lastStatus: 'error',
              lastError: message,
            },
          }
        : {
            ...latest,
            googleDrive: {
              ...latest.googleDrive,
              lastStatus: 'error',
              lastError: message,
            },
          };
    await saveCloudBackupConfig(db, updated, undefined, { silent: true });

    // 降级事件（备份失败待重试）按分级语义记 warn，单条聚合含失败步骤与前后状态
    steps.push({ step: '备份失败', ok: false, error: message });
    logWarn('cloud-backup', 'backup_failed', '云备份失败', {
      provider,
      mode,
      error: message,
      before: beforeState,
      after: cloudChannelStateSnapshot(updated, provider),
      steps,
      durationMs: Date.now() - startedAt,
    });

    return {
      provider,
      ok: false,
      prunedCount: 0,
      error: message,
    };
  }
}

/**
 * 向全部已启用且凭据就绪的云通道执行一次备份。
 */
export async function backupToAllEnabledProviders(
  db: SqlExecutor,
  deps?: CloudBackupDeps
): Promise<CloudBackupRunResult[]> {
  const overview = await getCloudBackupOverview(db, deps);
  if (overview.readyProviders.length === 0) {
    throw new Error('请先配置并启用至少一个云备份通道（WebDAV 或 Google Drive）');
  }

  const results: CloudBackupRunResult[] = [];
  for (const provider of overview.readyProviders) {
    results.push(await backupToCloudProvider(db, provider, deps));
  }
  return results;
}

/**
 * 列出指定云通道的全部历史备份快照（按时间倒序）。
 */
export async function listCloudSnapshots(
  db: SqlExecutor,
  provider: CloudProviderId,
  deps?: CloudBackupDeps
): Promise<CloudSnapshotItem[]> {
  const startedAt = Date.now();
  try {
    const fetchFn = deps?.fetchFn ?? fetch;
    const credentials = await resolveCredentials(deps);
    const config = await getCloudBackupConfig(db);

    let snapshots: CloudSnapshotItem[];
    if (provider === 'webdav') {
      const params = await getStoredWebDavParams(config, credentials);
      snapshots = await listWebDavSnapshots(params, fetchFn);
    } else {
      const { accessToken, folderId } = await resolveGoogleSession(db, config, credentials, deps);
      snapshots = await listGoogleDriveSnapshots(accessToken, folderId, fetchFn);
    }
    logDebug('cloud-backup', 'snapshots_listed', '读取云端快照列表', {
      provider,
      count: snapshots.length,
      durationMs: Date.now() - startedAt,
    });
    return snapshots;
  } catch (err) {
    logWarn('cloud-backup', 'snapshots_list_failed', '读取云端快照列表失败', {
      provider,
      error: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - startedAt,
    });
    throw err;
  }
}

/**
 * 从云端下载指定历史快照并执行完整结构、外键与完整性指纹校验（不修改本地数据库）。
 */
export async function downloadAndValidateCloudSnapshot(
  db: SqlExecutor,
  provider: CloudProviderId,
  snapshot: CloudSnapshotItem,
  deps?: CloudBackupDeps
): Promise<ValidatedLedgerImport> {
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'snapshot_downloaded',
    message: '下载并校验云端快照',
    context: () => ({ input: { provider, filename: snapshot.filename } }),
    run: async (step) => {
      const fetchFn = deps?.fetchFn ?? fetch;
      const credentials = await resolveCredentials(deps);
      const config = await getCloudBackupConfig(db);

      let rawText: string;
      if (provider === 'webdav') {
        const params = await getStoredWebDavParams(config, credentials);
        rawText = await downloadWebDavSnapshot(params, snapshot.filename, fetchFn);
      } else {
        const { accessToken } = await resolveGoogleSession(db, config, credentials, deps);
        rawText = await downloadGoogleDriveSnapshot(accessToken, snapshot.id, fetchFn);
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
 * 删除云端指定的单份历史快照。
 */
export async function deleteCloudSnapshot(
  db: SqlExecutor,
  provider: CloudProviderId,
  snapshot: CloudSnapshotItem,
  deps?: CloudBackupDeps
): Promise<void> {
  return traceWriteOperation({
    module: 'cloud-backup',
    event: 'snapshot_deleted',
    message: '删除云端快照',
    level: 'warn',
    context: () => ({ input: { provider, filename: snapshot.filename } }),
    run: async (step) => {
      const fetchFn = deps?.fetchFn ?? fetch;
      const credentials = await resolveCredentials(deps);
      const config = await getCloudBackupConfig(db);

      if (provider === 'webdav') {
        const params = await getStoredWebDavParams(config, credentials);
        await deleteWebDavSnapshot(params, snapshot.filename, fetchFn);
        step('删除 WebDAV 快照', { filename: snapshot.filename });
        return;
      }

      const { accessToken } = await resolveGoogleSession(db, config, credentials, deps);
      await deleteGoogleDriveSnapshot(accessToken, snapshot.id, fetchFn);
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

/** 清除待自动备份令牌（用于导入恢复 / 清空账本，或离线/关闭自动备份时防空转） */
export async function clearAutoBackupPending(db: SqlExecutor): Promise<void> {
  await db.run('DELETE FROM app_settings WHERE key = ?', [AUTO_BACKUP_PENDING_KEY]);
}

export async function hasAutoBackupPending(db: SqlExecutor): Promise<boolean> {
  return (await getAppSetting(db, AUTO_BACKUP_PENDING_KEY)) !== null;
}

/**
 * 静默自动云备份入口：由根布局在账本变动防抖后、启动时与重试到点时调用。
 * 冷却、并发与失败都不丢变更——返回 retryAfterMs 交由调用方重试，成功后才清除待备份令牌；
 * 未配置云通道或关闭自动备份时顺手清理残留待备份令牌，避免离线用户反复触发冷启动定时器。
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
    if (!overview.config.autoBackupEnabled || overview.readyProviders.length === 0) {
      await clearAutoBackupPending(db);
      return { results: [], retryAfterMs: null };
    }

    const token = await getAppSetting(db, AUTO_BACKUP_PENDING_KEY);
    const results: CloudBackupRunResult[] = [];
    for (const provider of overview.readyProviders) {
      results.push(await backupToCloudProvider(db, provider, deps, 'auto'));
    }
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
