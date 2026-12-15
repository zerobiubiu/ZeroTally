import type { SqlExecutor } from '../../../db/types';
import { getCloudBackupConfig, saveCloudBackupConfig } from '../config-repository';
import { ensureGoogleDriveFolder, ensureValidGoogleAccessToken } from '../google-drive-provider';
import type {
  CloudBackupConfig,
  CloudBackupDeps,
  CloudBackupEndpoint,
  CloudCredentialStore,
  GoogleDriveEndpoint,
  GoogleOAuthRuntime,
  WebDavEndpoint,
} from '../types';
import type { WebDavConnectionParams } from '../webdav-provider';

export async function resolveCredentials(deps?: CloudBackupDeps): Promise<CloudCredentialStore> {
  if (deps?.credentials) {
    return deps.credentials;
  }
  const mod = await import('../native-runtime');
  return mod.expoSecureCredentialStore;
}

export async function resolveGoogleOAuthRuntime(
  deps?: CloudBackupDeps
): Promise<GoogleOAuthRuntime> {
  if (deps?.googleOAuthRuntime) {
    return deps.googleOAuthRuntime;
  }
  const mod = await import('../native-runtime');
  return mod.expoGoogleOAuthRuntime;
}

export function resolvePresetGoogleClientId(deps?: CloudBackupDeps): string {
  if (deps?.presetGoogleClientId !== undefined) {
    return deps.presetGoogleClientId.trim();
  }
  const raw = process.env.EXPO_PUBLIC_GOOGLE_DRIVE_ANDROID_CLIENT_ID;
  return typeof raw === 'string' ? raw.trim() : '';
}

export function getEffectiveGoogleClientId(
  endpoint: Pick<GoogleDriveEndpoint, 'clientId'>,
  presetClientId: string
): string {
  const custom = endpoint.clientId.trim();
  return custom || presetClientId;
}

export function findEndpointOrThrow(
  config: CloudBackupConfig,
  endpointId: string
): CloudBackupEndpoint {
  const endpoint = config.endpoints.find((item) => item.id === endpointId);
  if (!endpoint) {
    throw new Error('未找到对应的云备份点，可能已被删除');
  }
  return endpoint;
}

export async function getStoredWebDavParams(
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

export async function resolveGoogleSession(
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

export async function persistGoogleFolderIdIfChanged(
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
