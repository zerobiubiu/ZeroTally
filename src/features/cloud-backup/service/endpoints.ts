import type { SqlExecutor } from '../../../db/types';
import { traceWriteOperation } from '../../../shared/diagnostics/logger';
import { createId } from '../../../shared/id/id';
import { getCloudBackupConfig, saveCloudBackupConfig } from '../config-repository';
import { authorizeGoogleDriveAccount, revokeGoogleDriveToken } from '../google-drive-provider';
import {
  GOOGLE_DRIVE_FOLDER_NAME,
  inferWebDavEndpointName,
  normalizeCloudEndpointName,
  normalizeGoogleClientId,
  normalizeGoogleDriveFolderName,
  normalizeWebDavDirectory,
  normalizeWebDavServerUrl,
} from '../rules';
import type {
  CloudBackupConfig,
  CloudBackupDeps,
  CloudBackupEndpointOverview,
  CloudBackupOverview,
  CloudCredentialStore,
  CloudProviderId,
  ConnectGoogleDriveEndpointInput,
  GoogleDriveEndpoint,
  SaveWebDavEndpointInput,
  WebDavEndpoint,
} from '../types';
import { testWebDavConnection, type WebDavConnectionParams } from '../webdav-provider';
import {
  findEndpointOrThrow,
  getEffectiveGoogleClientId,
  resolveCredentials,
  resolveGoogleOAuthRuntime,
  resolvePresetGoogleClientId,
} from './shared';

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

/**
 * 解析 WebDAV 连接参数：
 * 编辑态留空密码时，必须核验已有备份点的 serverUrl 与 username 均未变化才允许复用原密码，
 * 杜绝改 URL 后将旧密码随 Basic Auth 发送到新服务器导致凭据外泄。
 */
async function resolveWebDavParamsFromInput(
  input: SaveWebDavEndpointInput,
  credentials: CloudCredentialStore,
  existing?: WebDavEndpoint
): Promise<WebDavConnectionParams> {
  const serverUrl = normalizeWebDavServerUrl(input.serverUrl, input.allowInsecureHttp);
  const remoteDirectory = normalizeWebDavDirectory(input.remoteDirectory);
  const username = input.username.trim();
  if (!username) {
    throw new Error('请输入 WebDAV 账号');
  }

  let password = input.password ?? '';
  if (!password && input.id) {
    if (!existing) {
      throw new Error('修改连接参数时请重新输入 WebDAV 密码');
    }
    const existingUrl = existing.serverUrl.trim();
    const existingUsername = existing.username.trim();
    if (existingUrl !== serverUrl || existingUsername !== username) {
      throw new Error('修改服务器地址或账号后，请重新输入 WebDAV 密码');
    }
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
 * 测试 WebDAV 备份点连接（编辑已有备份点留空密码时，仅在地址与账号均未变更时允许复用原密码）。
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
      let existing: WebDavEndpoint | undefined;
      if (input.id && deps?.db) {
        const config = await getCloudBackupConfig(deps.db);
        existing = config.endpoints.find(
          (item): item is WebDavEndpoint => item.id === input.id && item.provider === 'webdav'
        );
      }
      const params = await resolveWebDavParamsFromInput(input, credentials, existing);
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
      const current = await getCloudBackupConfig(db);
      const existing = input.id
        ? current.endpoints.find(
            (item): item is WebDavEndpoint => item.id === input.id && item.provider === 'webdav'
          )
        : undefined;
      const params = await resolveWebDavParamsFromInput(input, credentials, existing);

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

      const isDifferentAccount =
        existing !== undefined &&
        existing.accountEmail !== null &&
        authResult.accountEmail !== null &&
        existing.accountEmail !== authResult.accountEmail;

      // 重新授权同一 Google 账号但响应未返回新 refresh_token 时，保留原有有效刷新令牌避免 1 小时后失效
      let mergedTokens = authResult.tokens;
      if (!mergedTokens.refreshToken && existing && !isDifferentAccount) {
        const previousTokens = await credentials.getGoogleDriveTokens(endpointId);
        if (previousTokens?.refreshToken) {
          mergedTokens = {
            ...mergedTokens,
            refreshToken: previousTokens.refreshToken,
          };
        }
      }

      await credentials.setGoogleDriveTokens(endpointId, mergedTokens);
      step('保存加密 OAuth 令牌');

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
